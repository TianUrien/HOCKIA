-- Rollback of 20261224190000_spam_sample_cleared_at_90_days.
-- Samples already cleared are not restored: the text is gone by design.

SET search_path = public;

DO $$
BEGIN
  PERFORM cron.unschedule('clear_expired_spam_samples_daily');
EXCEPTION
  WHEN others THEN RAISE NOTICE 'clear_expired_spam_samples_daily was not scheduled';
END $$;

DROP FUNCTION IF EXISTS public.clear_expired_spam_samples();
