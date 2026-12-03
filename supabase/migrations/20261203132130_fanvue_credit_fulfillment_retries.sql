CREATE OR REPLACE FUNCTION public.fulfill_fanvue_credit_purchase(
  p_invoice_id TEXT,
  p_user_id UUID,
  p_credits INTEGER,
  p_amount_cents INTEGER
)
RETURNS TABLE (
  purchase_id UUID,
  purchase_user_id UUID,
  purchase_credits INTEGER,
  new_balance INTEGER,
  already_fulfilled BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  purchase public.credit_purchases%ROWTYPE;
  balance INTEGER;
BEGIN
  -- Serialize deliveries for the same invoice, including before its row exists.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_invoice_id, 0));

  SELECT *
  INTO purchase
  FROM public.credit_purchases
  WHERE fanvue_invoice_id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.credit_purchases (
      user_id,
      credits,
      amount_cents,
      currency,
      status,
      billing_provider,
      fanvue_invoice_id,
      fulfilled_at
    )
    VALUES (
      p_user_id,
      p_credits,
      p_amount_cents,
      'usd',
      'fulfilled',
      'fanvue',
      p_invoice_id,
      timezone('utc'::text, now())
    )
    RETURNING * INTO purchase;
  ELSIF purchase.status = 'fulfilled' THEN
    RETURN QUERY
    SELECT
      purchase.id,
      purchase.user_id,
      purchase.credits,
      COALESCE((SELECT credits FROM public.profiles WHERE id = purchase.user_id), 0)::integer,
      TRUE;
    RETURN;
  ELSE
    UPDATE public.credit_purchases
    SET
      status = 'fulfilled',
      fulfilled_at = timezone('utc'::text, now()),
      updated_at = timezone('utc'::text, now())
    WHERE id = purchase.id
    RETURNING * INTO purchase;
  END IF;

  balance := public.add_credits(purchase.user_id, purchase.credits);

  RETURN QUERY
  SELECT purchase.id, purchase.user_id, purchase.credits, balance, FALSE;
END;
$$;
