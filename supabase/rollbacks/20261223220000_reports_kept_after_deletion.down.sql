-- Rollback for 20261223220000_reports_kept_after_deletion.sql
--
-- Going back means reports are erased again when an account is deleted. Kept
-- reports whose reporter or target is already gone cannot satisfy the old NOT
-- NULL columns, so they are deleted here: run this only with the founder's
-- yes, and after the previous server functions are deployed.
DO $$ BEGIN PERFORM cron.unschedule('purge_expired_reports_daily'); EXCEPTION WHEN others THEN NULL; END $$;
DROP TRIGGER IF EXISTS trg_keep_reports_on_profile_delete ON public.profiles;
DROP TRIGGER IF EXISTS trg_stamp_report_unlink ON public.user_reports;
DROP FUNCTION IF EXISTS public.keep_reports_on_profile_delete();
DROP FUNCTION IF EXISTS public.stamp_report_unlink();
DROP FUNCTION IF EXISTS public.stage_deleted_account_identity(uuid, text);
DROP FUNCTION IF EXISTS public.purge_expired_reports();

DELETE FROM public.user_reports WHERE reporter_id IS NULL OR target_id IS NULL;

ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_reporter_id_fkey;
ALTER TABLE public.user_reports ADD CONSTRAINT user_reports_reporter_id_fkey
  FOREIGN KEY (reporter_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_target_id_fkey;
ALTER TABLE public.user_reports ADD CONSTRAINT user_reports_target_id_fkey
  FOREIGN KEY (target_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.user_reports
  ALTER COLUMN reporter_id SET NOT NULL,
  ALTER COLUMN target_id SET NOT NULL,
  DROP COLUMN IF EXISTS deleted_target_id,
  DROP COLUMN IF EXISTS target_deleted_at,
  DROP COLUMN IF EXISTS reporter_deleted_at,
  DROP COLUMN IF EXISTS purge_after;
DROP TABLE IF EXISTS public.deleted_reported_accounts;

-- admin_get_reports: restore the previous definition from
-- supabase/migrations/202604111200_fix_admin_reports_auth_check.sql.
