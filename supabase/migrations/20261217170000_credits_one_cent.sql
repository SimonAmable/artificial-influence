-- 1 credit = 1 cent.
-- A credit used to be worth ~5 cents ($20 = 400 credits, top-ups 5 cents per credit).
-- Every balance, model price, plan grant and open reservation is multiplied by 5, so
-- nothing changes in dollar terms. Stripe prices stay the same.
-- Ledger history (credit_ledger, completed generations) keeps its original units.
-- Guarded: running it twice does nothing.

CREATE TABLE IF NOT EXISTS public.credit_unit_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
ALTER TABLE public.credit_unit_migrations ENABLE ROW LEVEL SECURITY;

-- Multiplies credit amounts inside a models.pricing_config document.
CREATE OR REPLACE FUNCTION public._scale_pricing_config(cfg JSONB, factor NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  result JSONB;
  k TEXT;
  v JSONB;
BEGIN
  IF cfg IS NULL THEN
    RETURN NULL;
  END IF;

  IF jsonb_typeof(cfg) = 'array' THEN
    SELECT COALESCE(jsonb_agg(public._scale_pricing_config(e, factor)), '[]'::jsonb)
      INTO result
      FROM jsonb_array_elements(cfg) AS e;
    RETURN result;
  END IF;

  IF jsonb_typeof(cfg) <> 'object' THEN
    RETURN cfg;
  END IF;

  result := '{}'::jsonb;
  FOR k, v IN SELECT * FROM jsonb_each(cfg) LOOP
    IF k IN ('credits', 'defaultCredits', 'defaultCreditsPerSecond', 'creditsPerSecond')
       AND jsonb_typeof(v) = 'number' THEN
      result := result || jsonb_build_object(k, (v::text)::numeric * factor);
    ELSIF k = 'values' AND jsonb_typeof(v) = 'object' THEN
      result := result || jsonb_build_object(k, (
        SELECT COALESCE(jsonb_object_agg(
          vk,
          CASE WHEN jsonb_typeof(vv) = 'number' THEN to_jsonb((vv::text)::numeric * factor) ELSE vv END
        ), '{}'::jsonb)
        FROM jsonb_each(v) AS t(vk, vv)
      ));
    ELSIF k = 'match' THEN
      result := result || jsonb_build_object(k, v);
    ELSE
      result := result || jsonb_build_object(k, public._scale_pricing_config(v, factor));
    END IF;
  END LOOP;
  RETURN result;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.credit_unit_migrations WHERE id = 'one_cent_x5') THEN
    RAISE NOTICE 'credits_one_cent already applied, skipping';
    RETURN;
  END IF;

  -- Balances
  UPDATE public.profiles SET credits = COALESCE(credits, 0) * 5 WHERE COALESCE(credits, 0) > 0;

  -- Model prices
  UPDATE public.models
  SET
    model_cost = model_cost * 5,
    model_cost_per_second = model_cost_per_second * 5,
    pricing_config = public._scale_pricing_config(pricing_config, 5),
    updated_at = timezone('utc'::text, now());

  -- Template prices
  UPDATE public.templates SET credits_cost = credits_cost * 5 WHERE credits_cost > 0;

  -- Open reservations and in-flight quotes, so refunds and settlements match the new balance
  UPDATE public.credit_reservations SET amount = amount * 5 WHERE status = 'reserved';
  UPDATE public.generations SET quoted_credits = quoted_credits * 5
    WHERE quoted_credits IS NOT NULL
      AND status IN ('pending', 'processing', 'starting', 'queued', 'generating');
  UPDATE public.viral_clone_jobs SET quoted_credits_total = quoted_credits_total * 5
    WHERE quoted_credits_total IS NOT NULL
      AND status NOT IN ('completed', 'failed', 'cancelled', 'canceled');
  UPDATE public.viral_clone_items SET quoted_credits = quoted_credits * 5
    WHERE quoted_credits IS NOT NULL
      AND status NOT IN ('completed', 'failed', 'cancelled', 'canceled');
  UPDATE public.template_runs SET credits_estimated = credits_estimated * 5
    WHERE credits_estimated > 0 AND status NOT IN ('complete', 'completed', 'failed');
  UPDATE public.templates SET last_run_credits = last_run_credits * 5 WHERE last_run_credits > 0;

  INSERT INTO public.credit_unit_migrations (id) VALUES ('one_cent_x5');
END;
$$;

DROP FUNCTION IF EXISTS public._scale_pricing_config(JSONB, NUMERIC);

-- Unpaid Stripe credit-pack checkouts created at the old rate (5 cents a credit) would
-- otherwise grant a fifth of what was paid. Rows already at 1 cent a credit are left alone,
-- so this is safe to run again after the code deploy to catch checkouts the old code made.
UPDATE public.credit_purchases
SET credits = amount_cents, updated_at = timezone('utc'::text, now())
WHERE status <> 'fulfilled'
  AND amount_cents > 0
  AND credits * 5 = amount_cents;

-- New rows start in the new unit.
ALTER TABLE public.templates ALTER COLUMN credits_cost SET DEFAULT 25;
ALTER TABLE public.models ALTER COLUMN model_cost SET DEFAULT 10;
ALTER TABLE public.models ALTER COLUMN model_cost_per_second SET DEFAULT 5;
-- Signup balance: 10 old credits = 50 new (the pricing page says 50 free credits).
ALTER TABLE public.profiles ALTER COLUMN credits SET DEFAULT 50;

-- Monthly plan grants (Stripe price ids), x5 of the April 2026 map. Legacy Pro (price_1SrWl8/price_1SrWmV)
-- stays at x5 of what production grants today (500 -> 2500), so no subscriber gets less.
CREATE OR REPLACE FUNCTION public.get_monthly_credits_for_price_id(price_id TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  credits_map JSONB := '{
    "price_1SrXYkK2MiVk67BiHuwPn21M": 500,
    "price_1SrXZ0K2MiVk67BiQY0XpX7z": 2500,
    "price_1SrXZDK2MiVk67Bi0Y57icpS": 30000,
    "price_1SrWkoGYRyfMJZ0CCuVwjLKc": 500,
    "price_1SrWl8GYRyfMJZ0CeXU9f7LE": 2500,
    "price_1SrWlMGYRyfMJZ0CTNcrZ1gS": 30000,
    "price_1TIyQeGYRyfMJZ0Cg7gwAPJE": 30000,
    "price_1TIySoGYRyfMJZ0CKCD93aWh": 30000,
    "price_1SrWlzGYRyfMJZ0CICD6aj5j": 500,
    "price_1SrWmVGYRyfMJZ0CyKUeZ5T9": 2500,
    "price_1SrWmtGYRyfMJZ0CzG1ac2Ra": 30000,
    "price_1TQK3qGYRyfMJZ0CFGGqUXJ8": 2000,
    "price_1TQK4BGYRyfMJZ0CdR1RMtUm": 2000,
    "price_1TQIqwGYRyfMJZ0CivzObR67": 5000,
    "price_1TQIrfGYRyfMJZ0C7s5GmQSw": 5000,
    "price_1TQIsxGYRyfMJZ0CzYtrgkNP": 30000,
    "price_1TQIvNGYRyfMJZ0CBCQJiJ6T": 30000,
    "price_1TQKZwGYRyfMJZ0CcVI6e5wM": 30000
  }'::JSONB;
BEGIN
  RETURN COALESCE((credits_map->>price_id)::INTEGER, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_monthly_credits_for_price_id(TEXT) TO authenticated, service_role;
