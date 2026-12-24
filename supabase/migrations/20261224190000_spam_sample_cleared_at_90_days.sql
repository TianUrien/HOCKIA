-- ============================================================================
-- Spam signals: the sample text is cleared before it is 90 days old
-- ============================================================================
-- spam_signals.sample_text holds up to 300 characters of a first message that
-- was sent to many people. The Privacy Policy (section 3.5) says the sample is
-- kept for up to 90 days. Nothing cleared it. Founder approved 2026-12-24.
--
-- The sample is written once, when the signal row is created; later repeats
-- only raise the counts and last_seen_at. So first_seen_at is the day the
-- sample was stored, and the clock does not restart when the member repeats
-- the message.
--
-- The job runs once a day, so it clears at 89 days: a sample cleared "at 90"
-- could live up to 24 hours longer than the policy's "up to 90 days".
--
-- Only the text is cleared. The row, its counts and its dates stay, so the
-- signal is still listed in the admin portal.
-- ============================================================================

SET search_path = public;

CREATE OR REPLACE FUNCTION public.clear_expired_spam_samples()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cleared integer;
BEGIN
  -- Cron (claims-less) or an admin may run it; nothing else.
  IF NOT (
    public.is_platform_admin()
    OR COALESCE(current_setting('request.jwt.claims', true), '') = ''
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  UPDATE spam_signals
     SET sample_text = NULL
   WHERE sample_text IS NOT NULL
     AND first_seen_at <= timezone('utc', now()) - interval '89 days';
  GET DIAGNOSTICS v_cleared = ROW_COUNT;

  RETURN v_cleared;
END;
$$;

COMMENT ON FUNCTION public.clear_expired_spam_samples() IS
  'Clears spam_signals.sample_text once the signal is 89 days old (the sample is stored when the signal is first seen), so that with a daily run no sample is ever kept past the 90 days the Privacy Policy states. Keeps the row and its counts. Run daily by cron; an admin may run it too. Returns how many samples were cleared.';

REVOKE ALL ON FUNCTION public.clear_expired_spam_samples() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_expired_spam_samples() TO authenticated, service_role;

DO $$
BEGIN
  PERFORM cron.unschedule('clear_expired_spam_samples_daily');
EXCEPTION
  WHEN undefined_function THEN NULL;
  WHEN insufficient_privilege THEN RAISE NOTICE 'Insufficient privilege to unschedule; continuing';
  WHEN others THEN RAISE NOTICE 'No prior clear_expired_spam_samples_daily schedule found';
END $$;
DO $$
BEGIN
  PERFORM cron.schedule('clear_expired_spam_samples_daily', '29 3 * * *',
    $cron$SELECT public.clear_expired_spam_samples();$cron$);
EXCEPTION
  WHEN undefined_function THEN RAISE NOTICE 'pg_cron not available; clear_expired_spam_samples_daily not scheduled';
END $$;
