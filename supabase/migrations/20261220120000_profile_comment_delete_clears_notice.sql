-- Profile comments: deleting a comment removes its notice.
--
-- A profile comment is hard deleted by its author (policy "Authors can delete
-- comments"). The notice it created (kind profile_comment_created) was only
-- cleared when the comment's status left 'visible': the trigger
-- profile_comments_notify runs AFTER INSERT OR UPDATE, never on DELETE. So the
-- recipient kept "commented on your profile" in Activity, with the text of a
-- comment that no longer exists, and tapping it opened an empty page.
-- Found in the iPhone check of release 1.3.30 (fault 24).
--
-- Now: an AFTER DELETE trigger clears that notice the same way the status
-- branch does (cleared_at), and drops the copied text from it. Post comments
-- and feed item comments already clear theirs
-- (20260427120000, 20261011150200), so they are not touched.
--
-- Existing rows: notices whose comment is already gone are cleared once here.
-- No function, grant or result shape that a client calls is changed, so
-- installed apps behave as before.
--
-- Rollback: supabase/rollbacks/20261220120000_profile_comment_delete_clears_notice.down.sql

CREATE OR REPLACE FUNCTION public.clear_profile_comment_notification_on_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profile_notifications
     SET cleared_at = coalesce(cleared_at, timezone('utc', now())),
         metadata = coalesce(metadata, '{}'::jsonb) - 'snippet'
   WHERE kind = 'profile_comment_created'
     AND source_entity_id = OLD.id;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.clear_profile_comment_notification_on_delete() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.clear_profile_comment_notification_on_delete IS
  'Clears the profile_comment_created notice, and the comment text copied into it, when the profile comment is deleted.';

DROP TRIGGER IF EXISTS profile_comments_clear_notice_on_delete ON public.profile_comments;

CREATE TRIGGER profile_comments_clear_notice_on_delete
  AFTER DELETE ON public.profile_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_profile_comment_notification_on_delete();

-- Notices left behind by comments deleted before this migration.
UPDATE public.profile_notifications n
   SET cleared_at = coalesce(n.cleared_at, timezone('utc', now())),
       metadata = coalesce(n.metadata, '{}'::jsonb) - 'snippet'
 WHERE n.kind = 'profile_comment_created'
   AND NOT EXISTS (SELECT 1 FROM public.profile_comments c WHERE c.id = n.source_entity_id)
   AND (n.cleared_at IS NULL OR n.metadata ? 'snippet');
