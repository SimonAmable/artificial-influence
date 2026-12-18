-- Nano Banana 2, 2 Lite and 2.1 cost 5 credits (5 cents) at 1K and below.
-- Higher resolutions and Nano Banana Pro keep their prices. The comparison on the pricing page
-- (lib/constants/presence-comparison.ts) shows these prices, so keep the two in step.

UPDATE public.models
SET
  model_cost = 5,
  pricing_config = jsonb_build_object('strategy', 'flat_per_output', 'credits', 5)
WHERE identifier = 'google/nano-banana-2-lite';

UPDATE public.models
SET
  model_cost = 5,
  pricing_config = jsonb_set(
    jsonb_set(pricing_config, '{defaultCredits}', '5'::jsonb),
    '{dimensions,0,values}',
    (pricing_config #> '{dimensions,0,values}') || '{"512": 5, "1k": 5}'::jsonb
  )
WHERE identifier = 'google/nano-banana-2'
  AND pricing_config #>> '{dimensions,0,parameter}' = 'resolution';

UPDATE public.models
SET
  model_cost = 5,
  pricing_config = jsonb_set(
    jsonb_set(pricing_config, '{defaultCredits}', '5'::jsonb),
    '{dimensions,0,values}',
    (pricing_config #> '{dimensions,0,values}') || '{"1k": 5}'::jsonb
  )
WHERE identifier = 'google/nano-banana-2.1'
  AND pricing_config #>> '{dimensions,0,parameter}' = 'resolution';
