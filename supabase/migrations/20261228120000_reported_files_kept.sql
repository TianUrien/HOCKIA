-- What was reported is kept while the report is open, and a video we took down
-- is deleted. Founder approved both, 2026-12-25 (hold-one-file and
-- reported-files-kept, design and Legal).
--
--   1. A report about a member keeps the profile photo they had when it was
--      made, until 7 days after it closes. Nothing else of the profile.
--   2. A reported video its owner deletes disappears at once (its row goes, so
--      no list and no new link); its file goes from Cloudflare 7 days after the
--      report closes. With no open report it is deleted at once, as before.
--   3. A video we took down, alone or inside a post, is deleted from Cloudflare
--      30 days later unless it was restored, is held or has an open report.
--      Until now nothing deleted it.
--   4. A video whose post its owner deleted goes the next night, with the same
--      exceptions. Until now it stayed in Cloudflare for ever.
--
-- Deleting an account does not change: everything goes at once, except what
-- is held.

-- Open: not closed yet, or closed less than p_grace ago.
CREATE OR REPLACE FUNCTION public.report_still_open(p_status text, p_reviewed_at timestamptz, p_grace interval)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT p_status IN ('pending', 'reviewed') OR coalesce(p_reviewed_at >= now() - p_grace, false)
$$;
REVOKE ALL ON FUNCTION public.report_still_open(text, timestamptz, interval) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. The profile photo a report was about
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reported_profile_photos (
  report_id uuid NOT NULL REFERENCES public.user_reports(id) ON DELETE CASCADE,
  object_path text NOT NULL,
  PRIMARY KEY (report_id, object_path)
);
CREATE INDEX IF NOT EXISTS reported_profile_photos_path_idx ON public.reported_profile_photos (object_path);
ALTER TABLE public.reported_profile_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reported_profile_photos FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.reported_profile_photos TO service_role;

CREATE OR REPLACE FUNCTION public.note_reported_profile_photo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO reported_profile_photos (report_id, object_path)
  SELECT DISTINCT NEW.id, t.object_path FROM file_hold_targets('profile_photo', NEW.target_id) t WHERE t.object_path IS NOT NULL
  ON CONFLICT DO NOTHING;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A report is never lost because of this.
  RAISE WARNING 'note_reported_profile_photo: %', SQLSTATE;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.note_reported_profile_photo() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_note_reported_profile_photo ON public.user_reports;
CREATE TRIGGER trg_note_reported_profile_photo AFTER INSERT ON public.user_reports
  FOR EACH ROW WHEN (NEW.content_type = 'user') EXECUTE FUNCTION public.note_reported_profile_photo();

-- ---------------------------------------------------------------------------
-- 2 and 3. Videos: what still has to go from Cloudflare
-- ---------------------------------------------------------------------------
-- 'owner': its owner deleted it while a report was open; the row is gone.
-- 'ended': its takedown or its post ended; a line appears once the job asked for the file.
CREATE TABLE IF NOT EXISTS public.kept_videos (
  stream_uid text PRIMARY KEY,
  video_id uuid NOT NULL,
  -- Null once the account is gone: then nothing but a hold keeps the file.
  owner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (reason IN ('owner', 'ended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text
);
CREATE INDEX IF NOT EXISTS kept_videos_video_idx ON public.kept_videos (video_id);
CREATE INDEX IF NOT EXISTS kept_videos_owner_idx ON public.kept_videos (owner_id);
ALTER TABLE public.kept_videos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kept_videos FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.kept_videos TO service_role;

-- A report about the video itself, or about a post that shows it.
CREATE OR REPLACE FUNCTION public.video_has_open_report(p_video_id uuid, p_grace interval)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_reports r
     WHERE public.report_still_open(r.status, r.reviewed_at, p_grace)
       AND ((r.content_type = 'video' AND r.content_id = p_video_id)
            OR (r.content_type = 'post' AND EXISTS (
                  SELECT 1 FROM user_posts up WHERE up.id = r.content_id AND up.images @> jsonb_build_array(jsonb_build_object('video_id', p_video_id::text))))))
$$;
REVOKE ALL ON FUNCTION public.video_has_open_report(uuid, interval) FROM PUBLIC, anon, authenticated;

-- video-delete asks this before it deletes anything. True: the file stays for
-- now, and only the row goes. The member is told the same in both cases.
CREATE OR REPLACE FUNCTION public.keep_reported_video(p_video_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT video_has_open_report(p_video_id, interval '7 days') THEN RETURN false; END IF;
  INSERT INTO kept_videos (stream_uid, video_id, owner_id, reason)
  SELECT v.cf_uid, v.id, v.user_id, 'owner' FROM player_videos v WHERE v.id = p_video_id AND v.cf_uid IS NOT NULL
  ON CONFLICT (stream_uid) DO NOTHING;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_reported_video(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.keep_reported_video(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.video_cleanup_eligible(
  p_grace interval DEFAULT interval '7 days', p_undo interval DEFAULT interval '30 days', p_max_attempts integer DEFAULT 200, p_limit integer DEFAULT 50)
RETURNS TABLE (stream_uid text, video_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ended AS (
    -- We took the video down and it can no longer be undone.
    SELECT v.cf_uid, v.id
      FROM content_takedowns ct JOIN player_videos v ON v.id = ct.content_id
     WHERE ct.content_type = 'video' AND ct.restored_at IS NULL AND ct.created_at < timezone('utc', now()) - p_undo AND v.status = 'removed'
    UNION
    -- Its post is gone and no other post shows it: at once if its owner deleted
    -- the post, after p_undo if we took it down.
    SELECT v.cf_uid, v.id
      FROM user_posts up
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(up.images) = 'array' THEN up.images ELSE '[]'::jsonb END) i
      JOIN player_videos v ON v.id::text = i->>'video_id' AND v.kind = 'post'
     WHERE up.deleted_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM user_posts live WHERE live.deleted_at IS NULL AND live.images @> jsonb_build_array(jsonb_build_object('video_id', v.id::text)))
       AND NOT EXISTS (SELECT 1 FROM content_takedowns ct JOIN user_posts d ON d.id = ct.content_id
                        WHERE ct.content_type = 'post' AND ct.restored_at IS NULL AND ct.created_at >= timezone('utc', now()) - p_undo
                          AND d.images @> jsonb_build_array(jsonb_build_object('video_id', v.id::text)))
  ),
  all_of_them AS (
    SELECT k.stream_uid, k.video_id FROM kept_videos k WHERE k.reason = 'owner'
    UNION
    SELECT e.cf_uid, e.id FROM ended e WHERE e.cf_uid IS NOT NULL
  )
  SELECT a.stream_uid, a.video_id
    FROM all_of_them a LEFT JOIN kept_videos k ON k.stream_uid = a.stream_uid
   WHERE k.deleted_at IS NULL AND coalesce(k.attempts, 0) < p_max_attempts
     AND ((k.reason = 'owner' AND k.owner_id IS NULL) OR NOT video_has_open_report(a.video_id, p_grace))
     AND NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.active AND f.stream_uid = a.stream_uid)
   ORDER BY coalesce(k.attempts, 0), a.stream_uid
   LIMIT greatest(p_limit, 0)
$$;
REVOKE ALL ON FUNCTION public.video_cleanup_eligible(interval, interval, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_cleanup_eligible(interval, interval, integer, integer) TO service_role;

-- What Cloudflare answered. p_error null: the file is gone.
CREATE OR REPLACE FUNCTION public.video_cleanup_result(p_stream_uid text, p_video_id uuid, p_error text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO kept_videos AS k (stream_uid, video_id, owner_id, reason, deleted_at, attempts, last_error)
  VALUES (p_stream_uid, p_video_id, (SELECT v.user_id FROM player_videos v WHERE v.id = p_video_id), 'ended',
          CASE WHEN p_error IS NULL THEN now() END, CASE WHEN p_error IS NULL THEN 0 ELSE 1 END, left(p_error, 500))
  ON CONFLICT (stream_uid) DO UPDATE
     SET deleted_at = EXCLUDED.deleted_at, attempts = k.attempts + EXCLUDED.attempts, last_error = EXCLUDED.last_error
$$;
REVOKE ALL ON FUNCTION public.video_cleanup_result(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.video_cleanup_result(text, uuid, text) TO service_role;

-- A line is of no use once the file and the video's own row are both gone.
CREATE OR REPLACE FUNCTION public.purge_kept_videos()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n integer;
BEGIN
  DELETE FROM kept_videos k WHERE k.deleted_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM player_videos v WHERE v.id = k.video_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_kept_videos() FROM PUBLIC, anon, authenticated, service_role;
DO $$ BEGIN PERFORM cron.schedule('purge_kept_videos_daily', '26 3 * * *', 'SELECT public.purge_kept_videos();'); END $$;

-- Same as 20261227100000, plus a video its owner deleted while reported.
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
    -- The photo a report was about, when the profile shows another one now.
    SELECT 'reported profile photo', 'avatars', k.object_path, r.target_id
      FROM reported_profile_photos k JOIN user_reports r ON r.id = k.report_id WHERE p_subject = 'reported_photo' AND k.report_id = p_subject_id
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
  UNION ALL
  -- Its owner deleted it while a report was open: the file is still in Cloudflare.
  SELECT 'video', NULL, NULL, NULL, k.video_id, k.stream_uid, k.owner_id
    FROM kept_videos k
   WHERE k.deleted_at IS NULL
     -- Its row still exists (a deletion that failed): listed above already.
     AND NOT EXISTS (SELECT 1 FROM player_videos v WHERE v.cf_uid = k.stream_uid)
     AND ((p_subject = 'video' AND k.video_id = p_subject_id) OR k.video_id::text IN (SELECT img->>'video_id' FROM images))
$$;
REVOKE ALL ON FUNCTION public.file_hold_targets(text, uuid) FROM PUBLIC, anon, authenticated;

-- Same as 20261227100000, plus those videos, listed apart.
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
    UNION ALL
    -- Deleted by its owner while reported: no position, the profile does not show it.
    SELECT 'video', k.video_id, NULL, NULL FROM kept_videos k WHERE k.owner_id = p_profile_id AND k.reason = 'owner' AND k.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM player_videos v WHERE v.cf_uid = k.stream_uid)
    UNION ALL
    -- The photo a report was about, once the profile shows another one. Its id is the report's.
    SELECT 'reported_photo', r.id, r.created_at, NULL FROM user_reports r WHERE r.target_id = p_profile_id
       AND EXISTS (SELECT 1 FROM reported_profile_photos k WHERE k.report_id = r.id
                    AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'avatars' AND o.name = k.object_path)
                    AND NOT file_address_in_use('avatars', k.object_path))
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', subject, 'position', pos, 'uploaded', uploaded, 'subject_id', id)
           || CASE WHEN subject = 'reported_photo' THEN jsonb_build_object('changed_since_the_report', true)
                   WHEN pos IS NULL THEN jsonb_build_object('deleted_by_its_owner', true) ELSE '{}'::jsonb END ORDER BY subject, pos), '[]'::jsonb) FROM items
$$;
REVOKE ALL ON FUNCTION public.file_hold_profile_items(uuid) FROM PUBLIC, anon, authenticated;

-- The reported photo can be held after it was changed: a subject of its own.
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_subject_check;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_subject_check CHECK (subject IN ('post', 'profile_photo', 'gallery_photo', 'club_photo', 'journey_photo', 'video', 'opportunity_cover', 'files', 'reported_photo'));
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
  ELSIF v_subject NOT IN ('post', 'profile_photo', 'gallery_photo', 'club_photo', 'journey_photo', 'video', 'opportunity_cover', 'reported_photo') OR v_subject_id IS NULL THEN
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
REVOKE ALL ON FUNCTION public.file_hold_start(uuid, uuid, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_start(uuid, uuid, text, uuid, jsonb) TO service_role;

-- Same as 20261227100000, plus the profile photo of an open report.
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
    -- The profile photo a report was about, even if it was changed since.
    AND NOT EXISTS (
      SELECT 1 FROM reported_profile_photos k JOIN user_reports r ON r.id = k.report_id
       WHERE q.bucket_id = 'avatars' AND k.object_path = q.object_path AND public.report_still_open(r.status, r.reviewed_at, p_grace))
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

-- Reports open today: the photo the member has now is the best we know.
INSERT INTO public.reported_profile_photos (report_id, object_path)
SELECT DISTINCT r.id, t.object_path FROM public.user_reports r CROSS JOIN LATERAL public.file_hold_targets('profile_photo', r.target_id) t
 WHERE r.content_type = 'user' AND r.status IN ('pending', 'reviewed') AND r.target_id IS NOT NULL AND t.object_path IS NOT NULL
ON CONFLICT DO NOTHING;
