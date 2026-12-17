-- Invited friends now get 100 free credits when they sign up through an invite link,
-- instead of 10% bonus credits on their first purchase. The inviter's reward is unchanged.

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

  INSERT INTO public.referral_rewards (
    referral_id, referrer_id, referred_user_id, purchase_key,
    purchase_credits, reward_credits, friend_bonus_credits, status, available_at
  ) VALUES (
    referral.id, referral.referrer_id, p_user_id, p_purchase_key,
    p_purchase_credits, reward_amount, 0, reward_status, now() + interval '14 days'
  );

  RETURN reward_status;
END;
$$;

-- Self-test. Runs inside a savepoint that is always rolled back, so it leaves no data.
-- Any failed check aborts this whole migration.
DO $test$
DECLARE
  inviter uuid := gen_random_uuid();
  friend uuid := gen_random_uuid();
  invite_code text;
  before_claim bigint;
  after_claim bigint;
  after_repeat bigint;
  after_purchase bigint;
  r text;
BEGIN
  BEGIN
    INSERT INTO auth.users (id, email, aud, role, created_at, updated_at)
    VALUES (inviter, 'selftest-inviter@example.invalid', 'authenticated', 'authenticated', now(), now()),
           (friend, 'selftest-friend@example.invalid', 'authenticated', 'authenticated', now(), now());

    invite_code := public.get_or_create_referral_code(inviter);
    SELECT credits INTO before_claim FROM public.profiles WHERE id = friend;

    r := public.claim_referral(friend, invite_code);
    IF r <> 'claimed' THEN RAISE EXCEPTION 'REFERRAL_TEST_FAIL claim=%', r; END IF;
    SELECT credits INTO after_claim FROM public.profiles WHERE id = friend;
    IF after_claim - before_claim <> 100 THEN
      RAISE EXCEPTION 'REFERRAL_TEST_FAIL signup bonus=%', after_claim - before_claim;
    END IF;

    r := public.claim_referral(friend, invite_code);
    SELECT credits INTO after_repeat FROM public.profiles WHERE id = friend;
    IF r <> 'already_referred' OR after_repeat <> after_claim THEN
      RAISE EXCEPTION 'REFERRAL_TEST_FAIL repeat claim=% credits=%', r, after_repeat - after_claim;
    END IF;

    r := public.record_referral_purchase(friend, 'selftest:1', 500);
    SELECT credits INTO after_purchase FROM public.profiles WHERE id = friend;
    IF r <> 'pending' OR after_purchase <> after_claim THEN
      RAISE EXCEPTION 'REFERRAL_TEST_FAIL purchase=% friend credits changed by %', r, after_purchase - after_claim;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.referral_rewards rr
      WHERE rr.purchase_key = 'selftest:1' AND rr.reward_credits = 500 AND rr.friend_bonus_credits = 0
    ) THEN
      RAISE EXCEPTION 'REFERRAL_TEST_FAIL reward row wrong';
    END IF;

    RAISE EXCEPTION 'REFERRAL_TEST_OK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'REFERRAL_TEST_OK' THEN
      RAISE EXCEPTION '%', SQLERRM;
    END IF;
  END;
END
$test$;
