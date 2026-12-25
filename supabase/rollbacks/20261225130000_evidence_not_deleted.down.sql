-- Rollback for 20261225130000_evidence_not_deleted.sql
--
-- Deploy the previous storage-cleanup function FIRST: the current one calls
-- storage_cleanup_eligible() and stops (deleting nothing) once it is gone.
DROP POLICY IF EXISTS "Blocked accounts cannot delete files" ON storage.objects;
DROP POLICY IF EXISTS "Blocked accounts cannot change files" ON storage.objects;
DROP POLICY IF EXISTS "Blocked accounts cannot upload files" ON storage.objects;

ALTER ROLE authenticator RESET pgrst.db_pre_request;
NOTIFY pgrst, 'reload config';

DROP FUNCTION IF EXISTS public.refuse_blocked_account_writes();
DROP FUNCTION IF EXISTS public.current_account_is_blocked();
DROP FUNCTION IF EXISTS public.storage_cleanup_eligible(interval, integer, integer);
DROP TRIGGER IF EXISTS trigger_unqueue_post_media_on_restore ON public.user_posts;
DROP FUNCTION IF EXISTS public.unqueue_post_media_on_restore();
DROP FUNCTION IF EXISTS public.user_post_media_paths(jsonb);
