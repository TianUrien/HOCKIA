-- Rollback of 20261228120000_reported_files_kept.sql. Refuses while a video its owner deleted still waits for
-- its report: without the table nobody would delete that file.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.kept_videos WHERE reason = 'owner' AND deleted_at IS NULL) THEN RAISE EXCEPTION 'a reported video is still kept: keep this migration'; END IF;
  IF EXISTS (SELECT 1 FROM public.file_holds WHERE subject = 'reported_photo') THEN RAISE EXCEPTION 'a reported photo was held: keep this migration'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.file_hold_targets(p_subject text, p_subject_id uuid)
RETURNS TABLE (what text, bucket_id text, object_path text, object_id uuid, video_id uuid, stream_uid text, account_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH images AS (
    SELECT up.author_id, i.img, i.n
      FROM user_posts up
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(up.images) = 'array' THEN up.images ELSE '[]'::jsonb END) WITH ORDINALITY AS i(img, n)
     WHERE p_subject = 'post' AND up.id = p_subject_id
  ),
  files(what, bucket, path, owner) AS (
    SELECT 'photo ' || n || CASE WHEN k.key = 'thumb_url' THEN ' (small)' ELSE '' END, 'user-posts', extract_storage_path(img->>k.key, 'user-posts'), author_id
      FROM images CROSS JOIN (VALUES ('url'), ('thumb_url')) AS k(key)
    UNION ALL
    SELECT 'profile photo', 'avatars', extract_storage_path(p.avatar_url, 'avatars'), p.id
      FROM profiles p WHERE p_subject = 'profile_photo' AND p.id = p_subject_id
    UNION ALL
    SELECT 'profile photo (full)', 'avatars', extract_storage_path(p.avatar_full_url, 'avatars'), p.id
      FROM profiles p WHERE p_subject = 'profile_photo' AND p.id = p_subject_id
    UNION ALL
    -- The picked file kept next to a fitted crest or logo (client lib/orgImage.ts).
    SELECT 'profile photo (original)', 'avatars', regexp_replace(extract_storage_path(p.avatar_url, 'avatars'), '/(crest|logo)_fit_([0-9]+\.[A-Za-z]+)$', '/\1_orig_\2'), p.id
      FROM profiles p WHERE p_subject = 'profile_photo' AND p.id = p_subject_id
    UNION ALL
    SELECT 'gallery photo', 'gallery', extract_storage_path(g.photo_url, 'gallery'), g.user_id
      FROM gallery_photos g WHERE p_subject = 'gallery_photo' AND g.id = p_subject_id
    UNION ALL
    SELECT 'club photo', 'club-media', extract_storage_path(m.file_url, 'club-media'), m.club_id
      FROM club_media m WHERE p_subject = 'club_photo' AND m.id = p_subject_id
    UNION ALL
    SELECT 'journey photo', 'journey', extract_storage_path(c.image_url, 'journey'), c.user_id
      FROM career_history c WHERE p_subject = 'journey_photo' AND c.id = p_subject_id
    UNION ALL
    SELECT 'journey photo', 'journey', extract_storage_path(a.image_url, 'journey'), a.user_id
      FROM umpire_appointments a WHERE p_subject = 'journey_photo' AND a.id = p_subject_id
    UNION ALL
    SELECT 'cover', 'role-covers', extract_storage_path(o.cover_url, 'role-covers'), o.club_id
      FROM opportunities o WHERE p_subject = 'opportunity_cover' AND o.id = p_subject_id
  )
  SELECT min(f.what), f.bucket, f.path, o.id, NULL::uuid, NULL::text, f.owner
    FROM files f JOIN storage.objects o ON o.bucket_id = f.bucket AND o.name = f.path
   GROUP BY f.bucket, f.path, o.id, f.owner
  UNION ALL
  SELECT 'video', NULL, NULL, NULL, v.id, v.cf_uid, v.user_id
    FROM player_videos v
   WHERE v.cf_uid IS NOT NULL
     AND ((p_subject = 'video' AND v.id = p_subject_id) OR v.id::text IN (SELECT img->>'video_id' FROM images))
$$;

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
    -- A held file is never deleted from here, under either address.
    AND q.bucket_id <> 'held-files'
    AND NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.active AND f.bucket_id = q.bucket_id AND f.object_path = q.object_path)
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

CREATE OR REPLACE FUNCTION public.file_hold_profile_items(p_profile_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH items(subject, id, uploaded, pos) AS (
    SELECT 'profile_photo', p.id, (SELECT o.created_at FROM storage.objects o WHERE o.bucket_id = 'avatars' AND o.name = extract_storage_path(p.avatar_url, 'avatars')), 1::bigint
      FROM profiles p WHERE p.id = p_profile_id AND p.avatar_url IS NOT NULL
    UNION ALL
    SELECT 'gallery_photo', g.id, g.created_at, row_number() OVER (ORDER BY g.order_index DESC, g.created_at DESC) FROM gallery_photos g WHERE g.user_id = p_profile_id
    UNION ALL
    SELECT 'club_photo', m.id, m.created_at, row_number() OVER (ORDER BY m.is_featured DESC, m.order_index DESC, m.created_at DESC) FROM club_media m WHERE m.club_id = p_profile_id
    UNION ALL
    SELECT 'journey_photo', x.id, x.created_at, row_number() OVER (ORDER BY x.start_date DESC NULLS LAST, x.created_at DESC)
      FROM (SELECT c.id, c.created_at, c.start_date FROM career_history c WHERE c.user_id = p_profile_id AND c.image_url IS NOT NULL
            UNION ALL
            SELECT a.id, a.created_at, a.start_date FROM umpire_appointments a WHERE a.user_id = p_profile_id AND a.image_url IS NOT NULL) x
    UNION ALL
    SELECT 'video', v.id, v.created_at, row_number() OVER (ORDER BY v.display_order DESC, v.created_at DESC) FROM player_videos v WHERE v.user_id = p_profile_id AND v.cf_uid IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', subject, 'position', pos, 'uploaded', uploaded, 'subject_id', id) ORDER BY subject, pos), '[]'::jsonb) FROM items
$$;

DROP TRIGGER IF EXISTS trg_note_reported_profile_photo ON public.user_reports;
DROP FUNCTION IF EXISTS public.note_reported_profile_photo();
DO $$ BEGIN PERFORM cron.unschedule('purge_kept_videos_daily'); EXCEPTION WHEN OTHERS THEN NULL; END $$;
DROP FUNCTION IF EXISTS public.purge_kept_videos();
DROP FUNCTION IF EXISTS public.video_cleanup_result(text, uuid, text);
DROP FUNCTION IF EXISTS public.video_cleanup_eligible(interval, interval, integer, integer);
DROP FUNCTION IF EXISTS public.keep_reported_video(uuid);
DROP FUNCTION IF EXISTS public.video_has_open_report(uuid, interval);
DROP TABLE IF EXISTS public.kept_videos;
DROP TABLE IF EXISTS public.reported_profile_photos;
DROP FUNCTION IF EXISTS public.report_still_open(text, timestamptz, interval);
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_subject_check;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_subject_check CHECK (subject IN ('post', 'profile_photo', 'gallery_photo', 'club_photo', 'journey_photo', 'video', 'opportunity_cover', 'files'));
CREATE OR REPLACE FUNCTION public.file_hold_start(
  p_admin_id uuid, p_report_id uuid DEFAULT NULL, p_subject text DEFAULT NULL, p_subject_id uuid DEFAULT NULL, p_files jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_subject text := p_subject;
  v_subject_id uuid := p_subject_id;
  v_hold uuid;
  v_n int;
  v_asked int;
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  IF p_report_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_reports r WHERE r.id = p_report_id) THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  IF p_files IS NOT NULL THEN
    IF jsonb_typeof(p_files) <> 'array' OR jsonb_array_length(p_files) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'files must list 1 to 40 addresses'; END IF;
    v_subject := 'files';
    v_subject_id := NULL;
  ELSIF v_subject IS NULL THEN
    IF p_report_id IS NULL THEN RAISE EXCEPTION 'Say what to hold: a report, a subject or files'; END IF;
    IF EXISTS (SELECT 1 FROM user_reports r WHERE r.id = p_report_id AND r.content_type = 'user') THEN
      -- Never guess: holding the profile photo would leave the reported one public.
      RETURN jsonb_build_object('state', 'needs_subject',
                                'items', (SELECT file_hold_profile_items(r.target_id) FROM user_reports r WHERE r.id = p_report_id));
    END IF;
    SELECT s.subject, s.subject_id INTO v_subject, v_subject_id FROM file_hold_subject(p_report_id) s;
    IF v_subject IS NULL OR v_subject_id IS NULL THEN RAISE EXCEPTION 'This report is not about something with files'; END IF;
  ELSIF v_subject NOT IN ('post', 'profile_photo', 'gallery_photo', 'club_photo', 'journey_photo', 'video', 'opportunity_cover') OR v_subject_id IS NULL THEN
    RAISE EXCEPTION 'Unknown subject';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS hold_targets (what text, bucket_id text, object_path text, object_id uuid, video_id uuid, stream_uid text, account_id uuid) ON COMMIT DROP;
  TRUNCATE hold_targets;
  IF v_subject = 'files' THEN
    INSERT INTO hold_targets
    SELECT 'file ' || row_number() OVER (), o.bucket_id, o.name, o.id, NULL, NULL,
           CASE WHEN split_part(o.name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN split_part(o.name, '/', 1)::uuid END
      FROM (SELECT DISTINCT e->>'bucket' AS b, e->>'path' AS p FROM jsonb_array_elements(p_files) e) x
      JOIN storage.objects o ON o.bucket_id = x.b AND o.name = x.p AND x.b <> 'held-files';
    SELECT count(DISTINCT (e->>'bucket', e->>'path')) INTO v_asked FROM jsonb_array_elements(p_files) e;
  ELSE
    INSERT INTO hold_targets SELECT * FROM file_hold_targets(v_subject, v_subject_id);
  END IF;
  SELECT count(*) INTO v_n FROM hold_targets;

  -- Asked again, or part of a case already held: the same hold answers.
  SELECT f.hold_id INTO v_hold FROM file_hold_files f JOIN file_holds h ON h.id = f.hold_id
   WHERE f.active AND (EXISTS (SELECT 1 FROM hold_targets t WHERE (t.bucket_id = f.bucket_id AND t.object_path = f.object_path) OR t.stream_uid = f.stream_uid)
                       OR (h.subject = v_subject AND h.subject_id = v_subject_id)
                       OR (v_subject = 'files' AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_files) e WHERE e->>'bucket' = f.bucket_id AND e->>'path' = f.object_path)))
   LIMIT 1;
  IF v_hold IS NOT NULL THEN
    -- A file of the same post that this hold does not have: say it, never skip it.
    IF EXISTS (SELECT 1 FROM hold_targets t WHERE NOT EXISTS (
                 SELECT 1 FROM file_hold_files f WHERE f.hold_id = v_hold AND ((t.bucket_id = f.bucket_id AND t.object_path = f.object_path) OR t.stream_uid = f.stream_uid)))
       AND (SELECT h.state FROM file_holds h WHERE h.id = v_hold) <> 'holding' THEN
      RAISE EXCEPTION 'Part of this is already held in % and part is not: hold the rest with files', v_hold;
    END IF;
    RETURN file_hold_get(v_hold);
  END IF;
  IF v_n = 0 THEN RAISE EXCEPTION 'No stored file found'; END IF;
  IF v_n <> coalesce(v_asked, v_n) THEN RAISE EXCEPTION 'One of the files was not found: nothing was held'; END IF;

  INSERT INTO file_holds (report_id, subject, subject_id, account_id, held_by)
  VALUES (p_report_id, v_subject, v_subject_id, (SELECT t.account_id FROM hold_targets t WHERE t.account_id IS NOT NULL LIMIT 1), p_admin_id)
  RETURNING id INTO v_hold;
  INSERT INTO file_hold_files (hold_id, what, bucket_id, object_path, object_id, video_id, stream_uid)
  SELECT v_hold, t.what, t.bucket_id, t.object_path, t.object_id, t.video_id, t.stream_uid FROM hold_targets t;
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (p_admin_id, 'hold_file', 'file_hold', v_hold, jsonb_build_object('report_id', p_report_id, 'subject', v_subject, 'files', v_n));
  RETURN file_hold_get(v_hold);
END;
$$;
