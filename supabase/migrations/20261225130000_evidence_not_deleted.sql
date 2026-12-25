-- Files that may be evidence are not deleted by the nightly clean-up, and a
-- blocked account cannot delete or change anything.
--
-- Found 2026-12-25 with Legal, before the Seguridad page reaches production:
--
-- 1. Taking a post down sets deleted_at. The trigger on user_posts then queues
--    every photo of the post, and the clean-up deletes queued files once they
--    are 7 days old without looking at the post again. Restoring the post did
--    not touch the queue, so a restored post lost its photos anyway, and a
--    takedown was, for photos, a deletion with a 7-day delay.
-- 2. An admin block ends the account's sessions, but a token already issued
--    stays valid for up to an hour. In that hour the access rules still let
--    the account delete its own stored files and comments.
--
-- What changes:
--   a. A post that comes back (deleted_at cleared, by anyone) drops its
--      pending queue rows.
--   b. The clean-up asks the database which queued files it may delete. A
--      file of a post is kept while the post is live, while an admin takedown
--      of it can still be undone (30 days), and while a report about the post
--      is open or closed less than 7 days ago.
--   c. Every write through the Data API from a blocked account is refused,
--      and so is every file upload, change or delete in Storage.
--
-- Not covered here: holding one file past these windows, and making its
-- public address stop working. That is the "hold one file" tool, still to be
-- decided.

-- ---------------------------------------------------------------------------
-- The storage paths of a post's photos and thumbnails.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.user_post_media_paths(p_images jsonb)
RETURNS SETOF text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT DISTINCT p.path
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_images) = 'array' THEN p_images ELSE '[]'::jsonb END) AS img
  CROSS JOIN LATERAL (
    VALUES (public.extract_storage_path(img->>'url', 'user-posts')),
           (public.extract_storage_path(img->>'thumb_url', 'user-posts'))
  ) AS p(path)
  WHERE p.path IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.user_post_media_paths(jsonb) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- a. A post that comes back keeps its photos.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.unqueue_post_media_on_restore()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM storage_cleanup_queue q
   WHERE q.bucket_id = 'user-posts'
     AND q.processed_at IS NULL
     AND q.object_path IN (SELECT public.user_post_media_paths(NEW.images));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.unqueue_post_media_on_restore() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_unqueue_post_media_on_restore ON public.user_posts;
CREATE TRIGGER trigger_unqueue_post_media_on_restore
  AFTER UPDATE OF deleted_at ON public.user_posts
  FOR EACH ROW
  WHEN (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)
  EXECUTE FUNCTION public.unqueue_post_media_on_restore();

-- ---------------------------------------------------------------------------
-- b. The queued files the clean-up may delete now.
--
-- A file under user-posts normally sits in its author's folder, so only that
-- author's posts are looked at. A row is kept back while any post that shows the file
--   - is live, or
--   - is under an admin takedown that can still be undone (30 days), or
--   - has an open report, or one closed less than the grace period ago: the
--     7 days start again when a report closes.
-- Every hold has an end: 30 days for a takedown, the report's closing plus the
-- grace for a report. An open report nobody closes shows as "Fuera de plazo"
-- on the Seguridad page.
-- Rows of other buckets pass as before.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.storage_cleanup_eligible(
  p_grace interval DEFAULT interval '7 days',
  p_max_attempts integer DEFAULT 200,
  p_limit integer DEFAULT 200
)
RETURNS TABLE (id uuid, bucket_id text, object_path text, attempts integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT q.id, q.bucket_id, q.object_path, q.attempts
  FROM storage_cleanup_queue q
  WHERE q.processed_at IS NULL
    AND q.queued_at < timezone('utc', now()) - p_grace
    AND q.attempts < p_max_attempts
    AND NOT (
      q.bucket_id = 'user-posts'
      AND EXISTS (
        SELECT 1
        FROM user_posts up
        WHERE up.author_id = CASE
                WHEN split_part(q.object_path, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  THEN split_part(q.object_path, '/', 1)::uuid
                ELSE up.author_id  -- a path outside an author's folder: look at every post
              END
          AND q.object_path IN (SELECT public.user_post_media_paths(up.images))
          AND (
            up.deleted_at IS NULL
            OR EXISTS (
              SELECT 1 FROM content_takedowns ct
               WHERE ct.content_type = 'post' AND ct.content_id = up.id
                 AND ct.restored_at IS NULL
                 AND ct.created_at >= timezone('utc', now()) - interval '30 days')
            OR EXISTS (
              SELECT 1 FROM user_reports r
               WHERE r.content_type = 'post' AND r.content_id = up.id
                 AND (r.status IN ('pending', 'reviewed')
                      OR r.reviewed_at >= timezone('utc', now()) - p_grace))
          )
      )
    )
  ORDER BY q.queued_at
  LIMIT greatest(p_limit, 0)
$$;
REVOKE ALL ON FUNCTION public.storage_cleanup_eligible(interval, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storage_cleanup_eligible(interval, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- c. A blocked account cannot write.
--
-- current_account_is_blocked() answers only about the caller. It is used by
-- the Storage rules below, which run as the caller, so the caller must be
-- able to execute it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_account_is_blocked()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT p.is_blocked FROM profiles p WHERE p.id = auth.uid()), false)
$$;
REVOKE ALL ON FUNCTION public.current_account_is_blocked() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_account_is_blocked() TO anon, authenticated, service_role;

-- Runs before every Data API request. Reads pass: a blocked account's app can
-- still learn that it is blocked. Every write (POST, PATCH, PUT, DELETE, which
-- includes every function call) from a blocked account is refused with 403.
-- Requests with no signed-in member (public pages, the server's own key) pass.
CREATE OR REPLACE FUNCTION public.refuse_blocked_account_writes()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_method text := current_setting('request.method', true);
BEGIN
  IF v_method IS NULL OR v_method IN ('GET', 'HEAD', 'OPTIONS') THEN
    RETURN;
  END IF;
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  IF public.current_account_is_blocked() THEN
    RAISE SQLSTATE 'PGRST' USING
      message = json_build_object(
        'code', 'account_blocked',
        'message', 'This account is blocked.')::text,
      detail = json_build_object('status', 403)::text;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_blocked_account_writes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refuse_blocked_account_writes() TO anon, authenticated, service_role;

-- The project had no pre-request function before this one. PostgREST runs a
-- single one: a later check must be called from inside it, not replace it.
ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.refuse_blocked_account_writes';
NOTIFY pgrst, 'reload config';

-- Storage does not run the pre-request function, so the same rule is written
-- as restrictive policies: they narrow every existing policy and grant
-- nothing. The server's own key bypasses them, as it does every policy.
DROP POLICY IF EXISTS "Blocked accounts cannot upload files" ON storage.objects;
CREATE POLICY "Blocked accounts cannot upload files" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO public
  WITH CHECK (NOT public.current_account_is_blocked());

DROP POLICY IF EXISTS "Blocked accounts cannot change files" ON storage.objects;
CREATE POLICY "Blocked accounts cannot change files" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO public
  USING (NOT public.current_account_is_blocked())
  WITH CHECK (NOT public.current_account_is_blocked());

DROP POLICY IF EXISTS "Blocked accounts cannot delete files" ON storage.objects;
CREATE POLICY "Blocked accounts cannot delete files" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO public
  USING (NOT public.current_account_is_blocked());
