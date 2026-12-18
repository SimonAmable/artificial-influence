-- Track every failed generation with a reason, so provider outages (an empty
-- fal/Replicate balance, a revoked key, a model taken down) show up quickly
-- instead of disappearing when the user's credits are refunded.
--
-- Two sources feed this table:
--   1. A trigger on public.generations: any row that becomes status='failed'
--      (async failures from webhooks / status polling, every provider).
--   2. The API routes, for failures at submission time, before a generations
--      row exists (e.g. fal answering 403 "Exhausted balance").
--
-- Service role only: no RLS policies, so users can't read each other's errors.

create table if not exists public.generation_failures (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid,
  generation_id uuid references public.generations (id) on delete set null,
  model text,
  provider text,
  generation_type text,
  -- submit = provider refused the request; provider = job failed after it was accepted
  stage text not null default 'provider',
  -- short machine-readable category, filled from error_message when not given
  error_code text,
  error_message text,
  http_status integer,
  provider_request_id text,
  metadata jsonb not null default '{}'::jsonb
);

alter table public.generation_failures enable row level security;
revoke all on public.generation_failures from anon, authenticated;

create index if not exists generation_failures_created_at_idx
  on public.generation_failures (created_at desc);
create index if not exists generation_failures_code_created_at_idx
  on public.generation_failures (error_code, created_at desc);
create unique index if not exists generation_failures_generation_id_key
  on public.generation_failures (generation_id)
  where generation_id is not null;

-- One place that turns a raw provider message into a category.
create or replace function public.classify_generation_error(
  p_message text,
  p_http_status integer default null
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_message is null and p_http_status is null then 'unknown'
    -- the user ran out of app credits (not our provider account)
    when p_message ~* 'insufficient credits when processing'
      then 'user_credits'
    -- our provider account: empty balance, billing, quota
    when p_http_status = 402
      or p_message ~* '(exhausted balance|insufficient (balance|credit|fund)|top up|billing|payment required|out of credits|quota exceeded|spend limit)'
      then 'provider_balance'
    -- the provider could not fetch a reference image / video URL
    when p_message ~* '(client error.* for url|failed to download the file|unauthorized for url|forbidden for url)'
      then 'reference_unreachable'
    -- our provider account: key revoked, account locked
    when p_http_status in (401, 403)
      or p_message ~* '(unauthori[sz]ed|forbidden|invalid (api )?(key|token)|user is locked|authentication|permission denied|status code: 40[13])'
      then 'provider_auth'
    when p_http_status = 429
      or p_message ~* '(rate limit|too many requests|throttl)'
      then 'rate_limited'
    when p_message ~* '(content.?policy|flagged|nsfw|safety|moderation|sensitive|prohibited)'
      then 'content_policy'
    when p_message ~* '(timed? ?out|timeout|stale pending|deadline)'
      then 'timeout'
    when p_message ~* '(failed to (download|upload)|storage)'
      then 'storage'
    when p_message ~* '(no image|no video|no audio|no output|no .*urls?|did not generate)'
      then 'no_output'
    when p_http_status = 422
      or p_message ~* '(unprocessable|validation|invalid|too (small|large|long|short)|must be|not supported|unsupported|should have (at least|at most)|input was rejected|could not generate|status code: 422|error code 1201)'
      then 'invalid_input'
    when p_http_status >= 500
      or p_message ~* '(internal server error|unavailable|bad gateway|queue status|server error|overloaded|queue is full|out of memory|interrupted|connection|readerror|request not found|canceled|cancelled)'
      then 'provider_error'
    else 'unknown'
  end;
$$;

create or replace function public.generation_failures_fill_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.error_code is null then
    new.error_code := public.classify_generation_error(new.error_message, new.http_status);
  end if;
  -- fal submit failures only know the endpoint, e.g.
  -- openai/gpt-image-2.6/sunburst/edit -> model openai/gpt-image-2.6/sunburst
  if new.model is null and new.metadata ? 'fal_endpoint_id' then
    select m.identifier into new.model
    from public.models m
    where new.metadata->>'fal_endpoint_id' = m.identifier
       or new.metadata->>'fal_endpoint_id' like m.identifier || '/%'
    order by length(m.identifier) desc
    limit 1;
    if new.model is null then
      new.model := new.metadata->>'fal_endpoint_id';
    end if;
  end if;
  if new.provider is null and new.model is not null then
    select m.provider into new.provider
    from public.models m
    where m.identifier = new.model
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists generation_failures_fill_defaults on public.generation_failures;
create trigger generation_failures_fill_defaults
  before insert on public.generation_failures
  for each row execute function public.generation_failures_fill_defaults();

-- Copy every generation that ends up failed. Never blocks the generations write.
create or replace function public.record_failed_generation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'failed'
     and (tg_op = 'INSERT' or old.status is distinct from 'failed') then
    begin
      insert into public.generation_failures (
        user_id, generation_id, model, generation_type, stage,
        error_message, provider_request_id, metadata
      )
      values (
        new.user_id, new.id, new.model, new.type, 'provider',
        new.error_message,
        coalesce(new.fal_request_id, new.replicate_prediction_id),
        jsonb_strip_nulls(jsonb_build_object(
          'tool', new.tool,
          'fal_endpoint_id', new.fal_endpoint_id,
          'quoted_credits', new.quoted_credits
        ))
      )
      on conflict (generation_id) where generation_id is not null do nothing;
    exception when others then
      raise warning 'record_failed_generation: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;

revoke all on function public.record_failed_generation() from public, anon, authenticated;

drop trigger if exists generations_record_failure on public.generations;
create trigger generations_record_failure
  after insert or update of status on public.generations
  for each row execute function public.record_failed_generation();

-- Backfill failures already stored on generations.
insert into public.generation_failures (
  created_at, user_id, generation_id, model, generation_type, stage,
  error_message, provider_request_id, metadata
)
select
  coalesce(g.finished_at, g.created_at), g.user_id, g.id, g.model, g.type, 'provider',
  g.error_message,
  coalesce(g.fal_request_id, g.replicate_prediction_id),
  jsonb_strip_nulls(jsonb_build_object('tool', g.tool, 'fal_endpoint_id', g.fal_endpoint_id, 'backfilled', true))
from public.generations g
where g.status = 'failed'
on conflict (generation_id) where generation_id is not null do nothing;

-- Quick read: what is failing, where, and why, by hour.
create or replace view public.generation_failure_summary
with (security_invoker = true)
as
select
  date_trunc('hour', f.created_at) as hour,
  f.provider,
  f.model,
  f.stage,
  f.error_code,
  count(*) as failures,
  count(distinct f.user_id) as users_affected,
  max(f.created_at) as last_failure_at,
  (array_agg(f.error_message order by f.created_at desc))[1] as latest_error
from public.generation_failures f
group by 1, 2, 3, 4, 5;

revoke all on public.generation_failure_summary from anon, authenticated;
