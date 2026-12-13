CREATE TABLE public.presence_takedown_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  reporter_email text NOT NULL CHECK (length(reporter_email) BETWEEN 3 AND 254),
  source_fingerprint text NOT NULL,
  content_reference text NOT NULL CHECK (length(content_reference) BETWEEN 3 AND 1024),
  category text NOT NULL CHECK (category IN ('likeness', 'minor_safety', 'intimate_content', 'copyright', 'other')),
  details text NOT NULL CHECK (length(details) BETWEEN 15 AND 2000),
  priority text NOT NULL CHECK (priority IN ('review', 'urgent')),
  jev_escalation_probability double precision CHECK (jev_escalation_probability BETWEEN 0 AND 1),
  reviewed_at timestamptz
);

CREATE INDEX presence_takedown_email_created_idx ON public.presence_takedown_reports (reporter_email, created_at DESC);
CREATE INDEX presence_takedown_source_created_idx ON public.presence_takedown_reports (source_fingerprint, created_at DESC);
CREATE INDEX presence_takedown_pending_idx ON public.presence_takedown_reports (priority, created_at) WHERE reviewed_at IS NULL;

ALTER TABLE public.presence_takedown_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.presence_takedown_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.presence_takedown_reports TO service_role;

CREATE FUNCTION public.submit_presence_takedown_report(
  reporter text,
  fingerprint text,
  reference text,
  reason text,
  description text
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  report_id uuid;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(fingerprint, 0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(reporter, 1));

  IF (SELECT count(*) FROM public.presence_takedown_reports
      WHERE source_fingerprint = fingerprint AND created_at >= now() - interval '1 hour') >= 12
    OR (SELECT count(*) FROM public.presence_takedown_reports
        WHERE reporter_email = reporter AND created_at >= now() - interval '1 hour') >= 5 THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.presence_takedown_reports (reporter_email, source_fingerprint, content_reference, category, details, priority)
  VALUES (reporter, fingerprint, reference, reason, description,
    CASE WHEN reason IN ('minor_safety', 'intimate_content', 'likeness') THEN 'urgent' ELSE 'review' END)
  RETURNING id INTO report_id;
  RETURN report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_presence_takedown_report(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_presence_takedown_report(text, text, text, text, text) TO service_role;
