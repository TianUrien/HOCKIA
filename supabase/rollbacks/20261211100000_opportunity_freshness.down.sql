-- ROLLBACK for 20261211100000_opportunity_freshness.sql.
-- NOT a migration (this folder is never pushed). Only for an emergency.
-- Apply with:  psql "$DB_URL" -v ON_ERROR_STOP=1 -1 -f <this file>
-- then:        supabase migration repair --status reverted 20261211100000 --linked
--
-- Softer first step, no rollback needed: turn the switch off
--   UPDATE application_response_settings SET freshness_enabled = false;
-- The job then does nothing; pending questions stay and are answered or
-- ignored without effect.
--
-- The migration redefined no existing function, policy or trigger, so there
-- are no previous bodies to restore. This file unschedules the job and drops
-- the new trigger, functions, table and columns.
--
-- Client note: a client build that already reads
-- opportunities.still_open_confirmed_at by name, or calls
-- confirm_opportunity_still_open, must be rolled back first (web) or tolerate
-- the error (native: the still-open card fails closed and the detail line is
-- simply absent when the read is select('*')).
--
-- NOT reverted: the three enum values on profile_notification_kind (Postgres
-- cannot drop an enum value). Notifications already written with them are
-- deleted below so clients never meet a kind whose server side is gone; an
-- unused value is harmless. Opportunities the job already closed stay closed
-- (closed_reason 'expired', auto_closed_at set): the publisher can reopen them.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'opportunity_freshness_daily';
  END IF;
END $$;

DROP TRIGGER IF EXISTS opportunities_mark_reopened ON public.opportunities;
DROP FUNCTION IF EXISTS public.opportunities_mark_reopened();
DROP FUNCTION IF EXISTS public.run_opportunity_freshness(timestamptz);
DROP FUNCTION IF EXISTS public.confirm_opportunity_still_open(uuid);

DELETE FROM public.profile_notifications
 WHERE kind::text IN ('opportunity_still_open_prompt', 'opportunity_still_open_last_call', 'opportunity_closed_unconfirmed');

DROP TABLE IF EXISTS public.opportunity_freshness_prompts;

ALTER TABLE public.opportunities DROP COLUMN IF EXISTS still_open_confirmed_at;
ALTER TABLE public.application_response_settings DROP COLUMN IF EXISTS freshness_enabled;
