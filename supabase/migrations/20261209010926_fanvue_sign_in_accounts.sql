CREATE TABLE public.fanvue_sign_in_accounts (
  fanvue_user_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX fanvue_sign_in_accounts_user_id_idx
  ON public.fanvue_sign_in_accounts (user_id);

ALTER TABLE public.fanvue_sign_in_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fanvue_sign_in_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.fanvue_sign_in_accounts TO service_role;
