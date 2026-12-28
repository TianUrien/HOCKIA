-- Rollback for 20261225120000_admin_portal_safety.sql
DROP FUNCTION IF EXISTS public.admin_log_safety_copy();
DROP FUNCTION IF EXISTS public.admin_act_on_report(uuid, text, text);
DROP FUNCTION IF EXISTS public.admin_get_report_detail(uuid);
DROP FUNCTION IF EXISTS public.admin_mark_watch_account(uuid, text, text);
DROP FUNCTION IF EXISTS public.admin_get_watch_accounts();
DROP FUNCTION IF EXISTS public.admin_get_safety();
DROP FUNCTION IF EXISTS public.admin_get_shared_devices();
DROP FUNCTION IF EXISTS public.admin_current_terms_version();
DROP FUNCTION IF EXISTS public.admin_base_watch_accounts();
DROP FUNCTION IF EXISTS public.admin_report_is_serious(text);
DROP FUNCTION IF EXISTS public.admin_report_place(text, text);
DROP TABLE IF EXISTS public.watch_account_reviews;
ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_admin_note_check;
ALTER TABLE public.user_reports DROP COLUMN IF EXISTS admin_note;
