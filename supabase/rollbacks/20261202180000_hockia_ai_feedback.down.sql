-- Rollback for 20261202180000_hockia_ai_feedback.sql.
-- Drops the admin RPC, the table (with its ratings) and the trigger function.
-- The client treats a missing table as "rating not saved" and keeps working.
BEGIN;
DROP FUNCTION IF EXISTS public.admin_get_hockia_ai_feedback(INT, TEXT, INT, INT, BOOLEAN);
DROP TABLE IF EXISTS public.hockia_ai_feedback;
DROP FUNCTION IF EXISTS public.set_hockia_ai_feedback_updated_at();
COMMIT;
