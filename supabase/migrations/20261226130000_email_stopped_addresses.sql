-- Which addresses must not be mailed: one rule, for single sends and batches.
--
-- Founder, 2026-12-25. Until now one bounce of any kind stopped an address for
-- good, while the batch check could fail and mail everyone. On production 134
-- of 136 bounced addresses had only temporary bounces.
--
--   * A spam complaint, an unsubscribe or a permanent bounce stops at once.
--   * A temporary bounce (mailbox full, server busy) pauses after 3 in a row, for
--     30 days from the last one: a stopped address gets no email, so nothing else
--     could ever start its count again. Then it is tried once more: a new bounce
--     pauses it again, an email that arrives starts the count again.
--   * A release (email_suppression_releases) forgives the bounces of sends made
--     up to its date. It never forgives a complaint or an unsubscribe.
--
-- "In a row" is by send date, over what we know: a send with no news yet does
-- not count either way.
SET search_path = public;

-- Every send asks by address, and there was no index for it.
CREATE INDEX IF NOT EXISTS idx_email_sends_recipient_lower ON public.email_sends (lower(recipient_email));

CREATE OR REPLACE FUNCTION public.email_stopped_addresses(p_emails text[])
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH asked AS (
    SELECT DISTINCT lower(e) AS address FROM unnest(p_emails) AS e WHERE e IS NOT NULL
  ), sends AS (
    SELECT a.address, s.status, s.created_at,
           r.released_at IS NULL OR s.created_at > r.released_at AS counts,
           s.status = 'bounced' AND EXISTS (
             SELECT 1 FROM email_events e
              WHERE e.resend_email_id = s.resend_email_id AND e.event_type = 'bounced'
                AND e.raw_payload->'data'->'bounce'->>'type' = 'Permanent') AS permanent
      FROM asked a
      JOIN email_sends s ON lower(s.recipient_email) = a.address
      LEFT JOIN email_suppression_releases r ON r.email = a.address
     WHERE s.status IN ('delivered', 'opened', 'clicked', 'bounced', 'complained', 'unsubscribed')
  ), arrived AS (
    SELECT address, max(created_at) AS last_at FROM sends
     WHERE status IN ('delivered', 'opened', 'clicked') GROUP BY address
  )
  SELECT coalesce(array_agg(x.address ORDER BY x.address), '{}')
    FROM (
      SELECT s.address
        FROM sends s LEFT JOIN arrived ok ON ok.address = s.address
       GROUP BY s.address
      HAVING bool_or(s.status IN ('complained', 'unsubscribed'))
          OR bool_or(s.permanent AND s.counts)
          OR count(*) FILTER (WHERE s.status = 'bounced' AND s.counts
                                AND (ok.last_at IS NULL OR s.created_at > ok.last_at)) >= 3
             AND max(s.created_at) FILTER (WHERE s.status = 'bounced') > now() - interval '30 days'
    ) x;
$$;
REVOKE ALL ON FUNCTION public.email_stopped_addresses(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_stopped_addresses(text[]) TO service_role;

COMMENT ON FUNCTION public.email_stopped_addresses(text[]) IS
  'The lowercased addresses, among those given, that must not be mailed. Used by the functions'' _shared/suppression.ts.';
