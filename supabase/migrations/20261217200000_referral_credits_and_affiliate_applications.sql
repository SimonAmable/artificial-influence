-- Invite-a-friend credits and affiliate applications.
--
-- Every user gets an invite code. When an invited friend makes their first purchase
-- (credit pack or first subscription payment), the inviter earns the same number of
-- credits, for up to 12 friends per calendar year. The inviter's reward is held for
-- 14 days so a refunded purchase can be voided before it pays out. The friend gets
-- 10% bonus credits on that first purchase straight away.
--
-- Affiliates (cash commission, for people with communities) now apply and are
-- approved by hand instead of signing themselves up.

-- ---------------------------------------------------------------------------
-- Invite codes
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.referral_codes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referral_codes_code_unique UNIQUE (code),
  CONSTRAINT referral_codes_code_format CHECK (code ~ '^[A-Z0-9]{8}$')
);

CREATE TABLE IF NOT EXISTS public.referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referrals_referred_user_unique UNIQUE (referred_user_id),
  CONSTRAINT referrals_not_self CHECK (referrer_id <> referred_user_id)
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer_id ON public.referrals (referrer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.referral_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
  referrer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  purchase_key text NOT NULL,
  purchase_credits integer NOT NULL CHECK (purchase_credits > 0),
  reward_credits integer NOT NULL CHECK (reward_credits >= 0),
  friend_bonus_credits integer NOT NULL CHECK (friend_bonus_credits >= 0),
  status text NOT NULL CHECK (status IN ('pending', 'granted', 'voided', 'capped')),
  available_at timestamptz NOT NULL,
  granted_at timestamptz,
  voided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Only a friend's first purchase pays out.
  CONSTRAINT referral_rewards_referral_unique UNIQUE (referral_id),
  CONSTRAINT referral_rewards_purchase_key_unique UNIQUE (purchase_key)
);

CREATE INDEX IF NOT EXISTS idx_referral_rewards_referrer ON public.referral_rewards (referrer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_referral_rewards_due ON public.referral_rewards (available_at) WHERE status = 'pending';

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_rewards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own referral code" ON public.referral_codes;
CREATE POLICY "Users can view own referral code"
  ON public.referral_codes FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Inviters can view own referrals" ON public.referrals;
CREATE POLICY "Inviters can view own referrals"
  ON public.referrals FOR SELECT
  USING (auth.uid() = referrer_id);

DROP POLICY IF EXISTS "Inviters can view own referral rewards" ON public.referral_rewards;
CREATE POLICY "Inviters can view own referral rewards"
  ON public.referral_rewards FOR SELECT
  USING (auth.uid() = referrer_id);

-- Affiliate code a signed-up user arrived with (?ref=), kept so purchases made outside
-- Stripe checkout (Fanvue) can still be attributed.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS affiliate_ref_code text;

-- ---------------------------------------------------------------------------
-- Functions (service role only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.referral_require_service_role()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.jwt() ->> 'role', '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_or_create_referral_code(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
  existing text;
  attempt integer := 0;
BEGIN
  PERFORM public.referral_require_service_role();

  SELECT code INTO existing FROM public.referral_codes WHERE user_id = p_user_id;
  IF existing IS NOT NULL THEN
    RETURN existing;
  END IF;

  LOOP
    attempt := attempt + 1;
    candidate := '';
    FOR i IN 1..8 LOOP
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
    END LOOP;

    BEGIN
      INSERT INTO public.referral_codes (user_id, code) VALUES (p_user_id, candidate);
      RETURN candidate;
    EXCEPTION WHEN unique_violation THEN
      -- Another request created this user's code first.
      SELECT code INTO existing FROM public.referral_codes WHERE user_id = p_user_id;
      IF existing IS NOT NULL THEN
        RETURN existing;
      END IF;
      IF attempt >= 10 THEN
        RAISE EXCEPTION 'Could not generate a unique referral code';
      END IF;
    END;
  END LOOP;
END;
$$;

-- Links a new account to the friend who invited it. Returns a status word.
CREATE OR REPLACE FUNCTION public.claim_referral(p_referred_user_id uuid, p_code text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized text := upper(trim(COALESCE(p_code, '')));
  inviter uuid;
  account_created timestamptz;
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

  SELECT created_at INTO account_created FROM auth.users WHERE id = p_referred_user_id;
  IF account_created IS NULL OR account_created < now() - interval '7 days' THEN
    RETURN 'not_new';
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
  ON CONFLICT (referred_user_id) DO NOTHING;

  RETURN 'claimed';
END;
$$;

-- Called after a purchase is fulfilled. Idempotent per purchase and per friend.
CREATE OR REPLACE FUNCTION public.record_referral_purchase(
  p_user_id uuid,
  p_purchase_key text,
  p_purchase_credits integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  referral public.referrals%ROWTYPE;
  used_this_year integer;
  reward_status text;
  reward_amount integer;
  bonus integer;
  reward_id uuid;
BEGIN
  PERFORM public.referral_require_service_role();

  IF p_purchase_credits IS NULL OR p_purchase_credits <= 0 OR COALESCE(trim(p_purchase_key), '') = '' THEN
    RETURN 'invalid';
  END IF;

  SELECT * INTO referral FROM public.referrals WHERE referred_user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'no_referral';
  END IF;

  IF EXISTS (SELECT 1 FROM public.referral_rewards WHERE referral_id = referral.id)
     OR EXISTS (SELECT 1 FROM public.referral_rewards WHERE purchase_key = p_purchase_key) THEN
    RETURN 'already_rewarded';
  END IF;

  -- Serialize the yearly cap check per inviter.
  PERFORM pg_advisory_xact_lock(hashtextextended('referral-cap:' || referral.referrer_id::text, 0));

  SELECT count(*) INTO used_this_year
  FROM public.referral_rewards
  WHERE referrer_id = referral.referrer_id
    AND status IN ('pending', 'granted')
    AND created_at >= date_trunc('year', timezone('utc', now()));

  IF used_this_year >= 12 THEN
    reward_status := 'capped';
    reward_amount := 0;
  ELSE
    reward_status := 'pending';
    reward_amount := p_purchase_credits;
  END IF;

  bonus := ceil(p_purchase_credits * 0.10)::integer;

  INSERT INTO public.referral_rewards (
    referral_id, referrer_id, referred_user_id, purchase_key,
    purchase_credits, reward_credits, friend_bonus_credits, status, available_at
  ) VALUES (
    referral.id, referral.referrer_id, p_user_id, p_purchase_key,
    p_purchase_credits, reward_amount, bonus, reward_status, now() + interval '14 days'
  )
  RETURNING id INTO reward_id;

  IF bonus > 0 THEN
    PERFORM public.grant_credits(
      p_user_id,
      bonus,
      'referral-bonus:' || p_purchase_key,
      'grant',
      reward_id::text,
      jsonb_build_object('reason', 'referral_friend_bonus', 'purchase_key', p_purchase_key)
    );
  END IF;

  RETURN reward_status;
END;
$$;

-- Pays out rewards whose 14-day hold has passed. Pass an inviter to settle only theirs.
CREATE OR REPLACE FUNCTION public.grant_due_referral_rewards(p_referrer_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  reward record;
  granted integer := 0;
BEGIN
  PERFORM public.referral_require_service_role();

  FOR reward IN
    SELECT id, referrer_id, reward_credits, purchase_key
    FROM public.referral_rewards
    WHERE status = 'pending'
      AND available_at <= now()
      AND (p_referrer_id IS NULL OR referrer_id = p_referrer_id)
    ORDER BY available_at
    FOR UPDATE SKIP LOCKED
  LOOP
    IF reward.reward_credits > 0 THEN
      PERFORM public.grant_credits(
        reward.referrer_id,
        reward.reward_credits,
        'referral-reward:' || reward.id::text,
        'grant',
        reward.id::text,
        jsonb_build_object('reason', 'referral_reward', 'purchase_key', reward.purchase_key)
      );
    END IF;

    UPDATE public.referral_rewards
    SET status = 'granted', granted_at = now()
    WHERE id = reward.id;

    granted := granted + 1;
  END LOOP;

  RETURN granted;
END;
$$;

-- For refunds: cancels a reward that has not paid out yet. Returns a status word.
CREATE OR REPLACE FUNCTION public.void_referral_reward(p_purchase_key text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_status text;
BEGIN
  PERFORM public.referral_require_service_role();

  SELECT status INTO current_status
  FROM public.referral_rewards
  WHERE purchase_key = p_purchase_key
  FOR UPDATE;

  IF current_status IS NULL THEN
    RETURN 'not_found';
  END IF;
  IF current_status <> 'pending' THEN
    RETURN current_status;
  END IF;

  UPDATE public.referral_rewards
  SET status = 'voided', voided_at = now()
  WHERE purchase_key = p_purchase_key;

  RETURN 'voided';
END;
$$;

-- ---------------------------------------------------------------------------
-- Affiliate applications
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.affiliate_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (length(trim(full_name)) BETWEEN 1 AND 120),
  contact_email text NOT NULL CHECK (length(contact_email) BETWEEN 3 AND 320),
  primary_platform text NOT NULL CHECK (length(primary_platform) BETWEEN 1 AND 60),
  community_links text[] NOT NULL CHECK (cardinality(community_links) BETWEEN 1 AND 5),
  audience_size text NOT NULL CHECK (length(audience_size) BETWEEN 1 AND 40),
  promotion_plan text NOT NULL CHECK (length(trim(promotion_plan)) BETWEEN 10 AND 2000),
  requested_code text NOT NULL CHECK (requested_code ~ '^[a-z0-9]{4,20}$'),
  agreed_to_terms_at timestamptz NOT NULL,
  agreed_terms_text text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT affiliate_applications_user_unique UNIQUE (user_id)
);

ALTER TABLE public.affiliate_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own affiliate application" ON public.affiliate_applications;
CREATE POLICY "Users can view own affiliate application"
  ON public.affiliate_applications FOR SELECT
  USING (auth.uid() = user_id);

-- Affiliates are created by approval now, never by the user directly.
DROP POLICY IF EXISTS "Users can insert own affiliate row" ON public.affiliates;

-- Approve by hand: SELECT public.approve_affiliate_application('<application id>');
-- Pass p_code to give a different code when the requested one is taken.
CREATE OR REPLACE FUNCTION public.approve_affiliate_application(
  p_application_id uuid,
  p_code text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  application public.affiliate_applications%ROWTYPE;
  affiliate_id uuid;
BEGIN
  PERFORM public.referral_require_service_role();

  SELECT * INTO application
  FROM public.affiliate_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Affiliate application not found: %', p_application_id;
  END IF;

  INSERT INTO public.affiliates (user_id, code, agreed_to_terms_at, agreed_terms_text, status)
  VALUES (
    application.user_id,
    lower(trim(COALESCE(p_code, application.requested_code))),
    application.agreed_to_terms_at,
    application.agreed_terms_text,
    'active'
  )
  ON CONFLICT (user_id) DO UPDATE SET status = 'active', updated_at = now()
  RETURNING id INTO affiliate_id;

  UPDATE public.affiliate_applications
  SET status = 'approved', reviewed_at = now(), updated_at = now()
  WHERE id = p_application_id;

  RETURN affiliate_id;
END;
$$;

REVOKE ALL ON FUNCTION public.referral_require_service_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_or_create_referral_code(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_referral(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_referral_purchase(uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.grant_due_referral_rewards(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.void_referral_reward(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_affiliate_application(uuid, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.referral_require_service_role() TO service_role;
GRANT EXECUTE ON FUNCTION public.get_or_create_referral_code(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_referral(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_referral_purchase(uuid, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.grant_due_referral_rewards(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.void_referral_reward(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_affiliate_application(uuid, text) TO service_role;
