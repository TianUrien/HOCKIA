-- Rollback for 20261227100000_hold_one_file.sql
--
-- STOP if a file is held: rolling back loses the record of where it came from
-- and its protection. This refuses to run then. Deploy the previous
-- delete-account, admin-actions, video-delete and video-playback-token first.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.file_holds WHERE state IN ('holding', 'held', 'releasing'))
     OR EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'held-files') THEN
    RAISE EXCEPTION 'A file is held: release it before rolling back';
  END IF;
END $$;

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

CREATE OR REPLACE FUNCTION public.purge_expired_reports()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_reports integer;
  v_identities integer;
BEGIN
  -- Cron (claims-less) or an admin may run it; nothing else.
  IF NOT (
    public.is_platform_admin()
    OR COALESCE(current_setting('request.jwt.claims', true), '') = ''
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  DELETE FROM user_reports WHERE purge_after IS NOT NULL AND purge_after <= v_now;
  GET DIAGNOSTICS v_reports = ROW_COUNT;

  DELETE FROM deleted_reported_accounts d
   WHERE (d.deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_reports r WHERE r.deleted_target_id = d.id))
      -- A hash staged for a deletion that never completed.
      OR (d.deleted_at IS NULL AND d.staged_at < v_now - interval '1 day');
  GET DIAGNOSTICS v_identities = ROW_COUNT;

  RETURN jsonb_build_object('reports_purged', v_reports, 'identities_purged', v_identities);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_report_detail(p_report_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_place text;
  v_target jsonb;
  v_takedown boolean := false;
  v_preview jsonb;
  v_content jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;
  v_place := admin_report_place(r.content_type, r.reason);

  SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role,
                            'blocked', coalesce(p.is_blocked, false), 'frozen', p.frozen_minor_at IS NOT NULL)
    INTO v_target FROM profiles p WHERE p.id = r.target_id;

  -- Content an admin can hide from here: an excerpt of its text and where it
  -- sits, never the photo or the video itself. Gone or already hidden: no
  -- takedown. An opportunity is taken down from its own admin page, where
  -- telling the publisher is chosen case by case.
  IF v_place = 'post' AND r.content_id IS NOT NULL
     AND r.content_type IN ('post', 'comment', 'profile_comment', 'feed_item', 'feed_item_comment', 'video') THEN
    v_preview := public.admin_content_preview(r.content_type, r.content_id);
    IF coalesce((v_preview->>'found')::boolean, false) THEN
      v_content := jsonb_build_object(
        'found', true,
        'excerpt', v_preview->>'excerpt',
        'post_id', v_preview->'post_id',
        'profile_id', v_preview->'context_profile_id',
        'profile_role', v_preview->'context_profile_role',
        'hidden', (v_preview->>'takedown_id') IS NOT NULL,
        -- Hiding a post deletes its photos 30 days later: the sheet says so.
        'has_photos', r.content_type = 'post' AND EXISTS (
          SELECT 1 FROM user_posts up WHERE up.id = r.content_id
             AND jsonb_typeof(up.images) = 'array' AND jsonb_array_length(up.images) > 0));
      v_takedown := (v_preview->>'takedown_id') IS NULL;
    ELSE
      v_content := jsonb_build_object('found', false);
    END IF;
  END IF;

  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'open_report', 'report', p_report_id, jsonb_build_object('place', v_place));

  RETURN jsonb_build_object(
    'id', r.id, 'category', r.category, 'place', v_place, 'status', r.status,
    'serious', admin_report_is_serious(r.category),
    'created_at', r.created_at, 'reviewed_at', r.reviewed_at, 'admin_note', r.admin_note,
    'words', btrim(regexp_replace(r.reason, '^\[(Chat|Offer) [0-9a-fA-F-]{8,}\]\s*', '')),
    'content_type', r.content_type,
    'content_id', CASE WHEN v_place IN ('post', 'opportunity') THEN r.content_id END,
    'content', v_content,
    'target', v_target,
    'target_deleted', (r.target_deleted_at IS NOT NULL OR v_target IS NULL),
    'reporter_deleted', (r.reporter_deleted_at IS NOT NULL OR r.reporter_id IS NULL),
    'can_block', (v_target IS NOT NULL AND NOT coalesce((v_target->>'blocked')::boolean, false) AND r.target_id <> auth.uid()),
    'can_takedown', v_takedown
  );
END;
$$;

DO $$ BEGIN
  PERFORM cron.unschedule('file_hold_reminders_daily');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
ALTER TABLE public.storage_cleanup_queue DROP CONSTRAINT IF EXISTS storage_cleanup_queue_not_held;
DROP FUNCTION IF EXISTS public.run_file_hold(jsonb);
DROP FUNCTION IF EXISTS public.queue_file_hold_reminders();
DROP FUNCTION IF EXISTS public.admin_get_file_holds();
DROP FUNCTION IF EXISTS public.file_hold_release_finish(uuid, boolean);
DROP FUNCTION IF EXISTS public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text);
DROP FUNCTION IF EXISTS public.file_hold_can_return(uuid);
DROP FUNCTION IF EXISTS public.file_address_in_use(text, text);
DROP FUNCTION IF EXISTS public.file_hold_copies(uuid, boolean, boolean);
DROP FUNCTION IF EXISTS public.file_hold_finish(uuid);
DROP FUNCTION IF EXISTS public.file_hold_places(uuid);
DROP FUNCTION IF EXISTS public.file_hold_start(uuid, uuid, text, uuid, jsonb);
DROP FUNCTION IF EXISTS public.file_hold_get(uuid);
DROP FUNCTION IF EXISTS public.file_hold_still_public(uuid);
DROP FUNCTION IF EXISTS public.file_hold_subject(uuid);
DROP FUNCTION IF EXISTS public.file_hold_profile_items(uuid);
DROP FUNCTION IF EXISTS public.file_hold_targets(text, uuid);
DROP FUNCTION IF EXISTS public.assert_hold_admin(uuid);
DROP FUNCTION IF EXISTS public.report_held_since(uuid);
DROP TABLE IF EXISTS public.file_hold_files;
DROP TABLE IF EXISTS public.file_holds;
-- The empty private bucket stays: the Storage API, not SQL, removes buckets.
