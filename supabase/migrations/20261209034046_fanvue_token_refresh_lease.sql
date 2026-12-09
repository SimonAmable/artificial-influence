ALTER TABLE public.social_connections
ADD COLUMN IF NOT EXISTS fanvue_refresh_lease_until timestamptz;
