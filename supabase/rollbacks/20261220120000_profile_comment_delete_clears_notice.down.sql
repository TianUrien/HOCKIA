-- Rollback for 20261220120000_profile_comment_delete_clears_notice.sql
-- Removes the delete trigger and its function. Notices already cleared stay
-- cleared: their comments no longer exist, so there is nothing to restore.

DROP TRIGGER IF EXISTS profile_comments_clear_notice_on_delete ON public.profile_comments;
DROP FUNCTION IF EXISTS public.clear_profile_comment_notification_on_delete();
