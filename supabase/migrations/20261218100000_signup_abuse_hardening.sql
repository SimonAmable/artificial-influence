-- Stop bot farming of free signup credits (Dec 18 incident):
-- bots signed up on throwaway domains, chained referral codes, and burned the 100-credit
-- referral bonus + 50 default credits on expensive video models.

-- 1. Blocked email domains. Accounts on these get no free credits and no referral bonus.
CREATE TABLE IF NOT EXISTS public.blocked_email_domains (
  domain text PRIMARY KEY,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.blocked_email_domains ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.blocked_email_domains FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.blocked_email_domains TO service_role;

INSERT INTO public.blocked_email_domains (domain, reason) VALUES
  ('termanila.media', 'bot farm 2026-12-18'),
  ('kadal.me', 'bot farm 2026-12-18'),
  ('yugo.life', 'bot farm 2026-12-18')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_blocked_email(p_email text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_email_domains d
    WHERE lower(split_part(COALESCE(p_email, ''), '@', 2)) = d.domain
  );
$$;
REVOKE ALL ON FUNCTION public.is_blocked_email(text) FROM PUBLIC, anon, authenticated;

-- 2. New profiles from blocked domains start with 0 credits and banned.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  blocked boolean := public.is_blocked_email(NEW.email);
BEGIN
  INSERT INTO public.profiles (id, email, full_name, credits, is_banned)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    CASE WHEN blocked THEN 0 ELSE 50 END,
    blocked
  );
  RETURN NEW;
END;
$$;

-- 3. Referral claims: no blocked domains, unconfirmed emails, new/banned inviters,
--    or more than 3 claims per inviter per 24h.
CREATE OR REPLACE FUNCTION public.claim_referral(p_referred_user_id uuid, p_code text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  signup_bonus constant integer := 100;
  normalized text := upper(trim(COALESCE(p_code, '')));
  inviter uuid;
  account_created timestamptz;
  referred_email text;
  referred_confirmed timestamptz;
  new_referral_id uuid;
BEGIN
  PERFORM public.referral_require_service_role();

  SELECT user_id INTO inviter FROM public.referral_codes WHERE code = normalized;
  IF inviter IS NULL THEN
    RETURN 'invalid_code';
  END IF;
  IF inviter = p_referred_user_id THEN
    RETURN 'self';
  END IF;
  IF EXISTS (SELECT 1 FROM public.referrals WHERE referred_user_id = p_referred_user_id) THEN
    RETURN 'already_referred';
  END IF;

  SELECT created_at, email, email_confirmed_at
    INTO account_created, referred_email, referred_confirmed
  FROM auth.users WHERE id = p_referred_user_id;
  IF account_created IS NULL OR account_created < now() - interval '7 days' THEN
    RETURN 'not_new';
  END IF;

  IF public.is_blocked_email(referred_email) OR referred_confirmed IS NULL THEN
    RETURN 'blocked';
  END IF;

  -- Inviter must be an established, unbanned, non-blocked account that was not itself a referral.
  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = inviter
      AND (p.is_banned = true
           OR p.created_at > now() - interval '7 days'
           OR public.is_blocked_email(p.email))
  ) OR EXISTS (SELECT 1 FROM public.referrals WHERE referred_user_id = inviter) THEN
    RETURN 'blocked';
  END IF;

  IF (SELECT count(*) FROM public.referrals
      WHERE referrer_id = inviter AND created_at > now() - interval '24 hours') >= 3 THEN
    RETURN 'rate_limited';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.credit_purchases
    WHERE user_id = p_referred_user_id AND status = 'fulfilled'
  ) OR EXISTS (
    SELECT 1 FROM public.subscriptions WHERE user_id = p_referred_user_id
  ) THEN
    RETURN 'has_purchases';
  END IF;

  INSERT INTO public.referrals (referrer_id, referred_user_id, code)
  VALUES (inviter, p_referred_user_id, normalized)
  ON CONFLICT (referred_user_id) DO NOTHING
  RETURNING id INTO new_referral_id;

  IF new_referral_id IS NULL THEN
    RETURN 'already_referred';
  END IF;

  PERFORM public.grant_credits(
    p_referred_user_id,
    signup_bonus,
    'referral-signup-bonus:' || p_referred_user_id::text,
    'grant',
    new_referral_id::text,
    jsonb_build_object('reason', 'referral_signup_bonus', 'code', normalized)
  );

  RETURN 'claimed';
END;
$$;

-- 4. Ban the bot ring and zero their balances.
UPDATE public.profiles p
SET is_banned = true, credits = 0
WHERE public.is_blocked_email(p.email)
   OR p.email = 'dewisurtini35@gmail.com'
   OR p.id IN (
     SELECT referred_user_id FROM public.referrals r
     WHERE r.referrer_id IN (
       SELECT user_id FROM public.referral_codes WHERE code IN ('SHCPYE34', 'SSG84CAV')
     )
   );
