-- Rollback of 20261228120000_reported_files_kept.sql. Refuses while a video its owner deleted still waits for
-- its report: without the table nobody would delete that file.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.kept_videos WHERE reason = 'owner' AND deleted_at IS NULL) THEN RAISE EXCEPTION 'a reported video is still kept: keep this migration'; END IF;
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
    SELECT 'club_photo', m.id, m.created_at, row_number() OVER (ORDER BY m.is_featured DESC, m.order_index ASC, m.created_at ASC) FROM club_media m WHERE m.club_id = p_profile_id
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
