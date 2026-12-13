-- Install before deploying the MCP route changes. Service-role only RPCs.
alter table public.mcp_oauth_tokens add column if not exists resource text;
alter table public.mcp_oauth_tokens add column if not exists family_id uuid not null default gen_random_uuid();
alter table public.mcp_oauth_tokens add column if not exists refresh_expires_at timestamptz not null default (now() + interval '30 days');
alter table public.mcp_tool_calls add column if not exists duration_ms integer;
create index if not exists mcp_token_family_idx on public.mcp_oauth_tokens(family_id);

create or replace function public.mcp_exchange_token(
  p_grant text, p_client_id text, p_credential_hash text, p_redirect_uri text,
  p_verifier text, p_resource text, p_access_hash text, p_refresh_hash text, p_scope text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  c public.mcp_oauth_codes%rowtype;
  t public.mcp_oauth_tokens%rowtype;
  v_user uuid; v_scopes text[]; v_family uuid := gen_random_uuid(); v_expiry timestamptz := now() + interval '30 days';
begin
  if p_resource is null or p_resource = '' then return jsonb_build_object('error','invalid_target'); end if;
  if p_grant = 'authorization_code' then
    select * into c from public.mcp_oauth_codes where code_hash = p_credential_hash and client_id = p_client_id for update;
    if not found or c.consumed_at is not null or c.expires_at <= now() or c.redirect_uri is distinct from p_redirect_uri
      or c.resource is distinct from p_resource or c.code_challenge_method is distinct from 'S256'
      or p_verifier is null or p_verifier !~ '^[A-Za-z0-9._~-]{43,128}$'
      or c.code_challenge is distinct from rtrim(translate(encode(sha256(convert_to(p_verifier,'UTF8')),'base64'),'+/','-_'),'=')
    then return jsonb_build_object('error','invalid_grant'); end if;
    update public.mcp_oauth_codes set consumed_at = now() where id = c.id;
    v_user := c.user_id; v_scopes := c.scopes;
  elsif p_grant = 'refresh_token' then
    select * into t from public.mcp_oauth_tokens where refresh_token_hash = p_credential_hash and client_id = p_client_id for update;
    if not found then return jsonb_build_object('error','invalid_grant'); end if;
    if t.revoked_at is not null then
      update public.mcp_oauth_tokens set revoked_at = coalesce(revoked_at, now()) where family_id = t.family_id;
      return jsonb_build_object('error','invalid_grant');
    end if;
    if t.refresh_expires_at <= now() or t.resource is distinct from p_resource then return jsonb_build_object('error','invalid_grant'); end if;
    v_scopes := t.scopes;
    if p_scope is not null then
      v_scopes := regexp_split_to_array(trim(p_scope),'\s+');
      if not v_scopes <@ t.scopes then return jsonb_build_object('error','invalid_scope'); end if;
    end if;
    update public.mcp_oauth_tokens set revoked_at = now() where id = t.id;
    v_user := t.user_id; v_family := t.family_id; v_expiry := t.refresh_expires_at;
  else return jsonb_build_object('error','unsupported_grant_type'); end if;
  insert into public.mcp_oauth_tokens(access_token_hash, refresh_token_hash, client_id, user_id, scopes, expires_at, resource, family_id, refresh_expires_at)
    values(p_access_hash,p_refresh_hash,p_client_id,v_user,v_scopes,now()+interval '1 hour',p_resource,v_family,v_expiry);
  return jsonb_build_object('scopes',v_scopes);
end;
$$;
revoke all on function public.mcp_exchange_token(text,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.mcp_exchange_token(text,text,text,text,text,text,text,text,text) to service_role;

create or replace function public.mcp_search_assets(p_user_id uuid, p_search text default '', p_category text default null, p_type text default null, p_limit integer default 50, p_offset integer default 0)
returns setof public.assets language sql stable security invoker set search_path = '' as $$
  select a.* from public.assets a
  where a.user_id = p_user_id and (p_category is null or a.category = p_category)
    and (p_type is null or a.asset_type = p_type)
    and (coalesce(trim(p_search),'') = '' or not exists (
      select 1 from regexp_split_to_table(lower(trim(p_search)), '\s+') term
      where strpos(lower(concat_ws(' ',a.title,a.description,array_to_string(a.tags,' '))),term) = 0
    ))
  order by (lower(a.title) = lower(trim(p_search))) desc, a.title asc nulls last, a.id
  limit least(greatest(p_limit,1),101) offset greatest(p_offset,0);
$$;
revoke all on function public.mcp_search_assets(uuid,text,text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.mcp_search_assets(uuid,text,text,text,integer,integer) to service_role;

create table if not exists public.mcp_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  tool_name text not null,
  idempotency_key text not null,
  request_hash text not null,
  status text not null default 'running' check(status in ('running','completed','failed')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, tool_name, idempotency_key)
);
alter table public.mcp_operations enable row level security;
revoke all on public.mcp_operations from anon, authenticated;
grant all on public.mcp_operations to service_role;
