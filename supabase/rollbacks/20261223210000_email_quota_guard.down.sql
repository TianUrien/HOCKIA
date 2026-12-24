-- Rollback for 20261223210000_email_quota_guard.sql
--
-- Order: first deploy the previous version of the functions that send email
-- (with these functions gone, the new senders read no status and hold
-- nothing, so the other order is safe too). Then run this.
DO $$ BEGIN PERFORM cron.unschedule('email_quota_alert_hourly'); EXCEPTION WHEN others THEN NULL; END $$;
DROP FUNCTION IF EXISTS public.check_email_quota_alert();
DROP FUNCTION IF EXISTS public.email_quota_status();
DELETE FROM public.app_settings WHERE key = 'email_quota_alerted';
-- enqueue_admin_market_digest keeps the widened condition; it is harmless
-- without quota alerts in the queue.
