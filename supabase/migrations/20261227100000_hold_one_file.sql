-- Hold one file: hide what was reported without deleting it.
--
-- For a serious case (first version: suspected sexual content of a minor).
-- The files' public addresses stop working, the files still exist, and nobody
-- opens them. The founder decides and engineering runs it; no button in the
-- portal. Steps: docs/engineering/operations.md, "Hold one file".
--
--   * One hold is one case: a post, a profile photo, a video. One photo is
--     several files (large and small), held together, all or nothing.
--   * A stored file moves to a private bucket only the server can reach. A
--     video stays in Cloudflare (signed links only): no new link is issued and
--     no deletion path may remove it.
--   * The case stays open, not the report: the hold has its own state.
--   * The record holds ids, addresses, dates and fixed values. No free text.
--   * No date ends a hold. The founder gets an email every 30 days.
--
-- Left open on purpose, waiting for the founder (2026-12-25): how long the
-- record is kept after a hold ends, and what to do with a file whose post or
-- account is gone. Until then nothing here deletes a record, and such a file
-- stays held.

INSERT INTO storage.buckets (id, name, public) VALUES ('held-files', 'held-files', false)
ON CONFLICT (id) DO UPDATE SET public = false;
-- No access rule is written for this bucket on purpose: with none, members and
-- visitors can neither read, list, write nor delete in it.

CREATE TABLE IF NOT EXISTS public.file_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- No foreign keys: the hold outlives the report, the account, the post and the admin.
  report_id uuid,
  subject text NOT NULL CHECK (subject IN ('post', 'profile_photo', 'gallery_photo', 'club_photo', 'journey_photo', 'video', 'opportunity_cover', 'files')),
  subject_id uuid,
  account_id uuid,
  state text NOT NULL DEFAULT 'holding' CHECK (state IN ('holding', 'held', 'releasing', 'returned', 'deleted', 'failed')),
  held_by uuid NOT NULL,
  held_at timestamptz NOT NULL DEFAULT now(),
  -- When every copy was last seen closed. Null: not checked, or one still opens.
  copies_closed_at timestamptz,
  -- When the copies kept around the world were last told to go. Null: never, or it failed.
  copies_purged_at timestamptz,
  release_result text CHECK (release_result IN ('return', 'delete')),
  release_reason text CHECK (release_reason IN ('authority_says_delete', 'authority_says_not_illegal', 'wrong_file')),
  answer_date date,
  breaks_rules boolean,
  case_number text CHECK (case_number IS NULL OR case_number ~ '^[A-Za-z0-9./_-]{1,40}$'),
  released_by uuid,
  released_at timestamptz,
  last_reminded_at timestamptz,
  CONSTRAINT file_holds_subject_id CHECK (subject = 'files' OR subject_id IS NOT NULL),
  CONSTRAINT file_holds_release_rule CHECK (
    release_reason IS NULL AND release_result IS NULL
    OR (release_reason = 'authority_says_delete' AND release_result = 'delete' AND answer_date IS NOT NULL)
    -- Not illegal can still break our rules: only the founder's "it does not" lets it back.
    OR (release_reason = 'authority_says_not_illegal' AND release_result = 'return' AND answer_date IS NOT NULL AND breaks_rules IS FALSE)
    OR (release_reason = 'wrong_file' AND release_result = 'return'))
);
CREATE INDEX IF NOT EXISTS file_holds_report_idx ON public.file_holds (report_id);

CREATE TABLE IF NOT EXISTS public.file_hold_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_id uuid NOT NULL REFERENCES public.file_holds(id) ON DELETE CASCADE,
  what text NOT NULL,
  bucket_id text,
  object_path text,
  object_id uuid,
  video_id uuid,
  stream_uid text,
  -- True from the start of the hold until it ends or fails.
  active boolean NOT NULL DEFAULT true,
  CONSTRAINT file_hold_files_what CHECK (
    (bucket_id IS NOT NULL AND object_path IS NOT NULL AND bucket_id <> 'held-files' AND stream_uid IS NULL)
    OR (stream_uid IS NOT NULL AND bucket_id IS NULL AND object_path IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS file_hold_files_one_file ON public.file_hold_files (bucket_id, object_path) WHERE active AND bucket_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS file_hold_files_one_video ON public.file_hold_files (stream_uid) WHERE active AND stream_uid IS NOT NULL;
CREATE INDEX IF NOT EXISTS file_hold_files_hold_idx ON public.file_hold_files (hold_id);

ALTER TABLE public.file_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_hold_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.file_holds, public.file_hold_files FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.file_holds, public.file_hold_files TO service_role;

-- Since when a report has a hold that has not ended. Null: none.
CREATE OR REPLACE FUNCTION public.report_held_since(p_report_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT min(h.held_at) FROM file_holds h WHERE h.report_id = p_report_id AND h.state IN ('holding', 'held', 'releasing')
$$;
REVOKE ALL ON FUNCTION public.report_held_since(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assert_hold_admin(p_admin_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_admin_id AND (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE) THEN
    RAISE EXCEPTION 'admin_id is not an admin';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_hold_admin(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The files of a post, a photo, a video or a cover, by address.
-- Nobody opens anything to find them. A file no longer stored is not listed.
-- ---------------------------------------------------------------------------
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
REVOKE ALL ON FUNCTION public.file_hold_targets(text, uuid) FROM PUBLIC, anon, authenticated;

-- What a profile shows, to say which one was reported: kind, position, upload
-- date and id. Never an address. Position counts that kind only, in the order
-- the profile shows it (useGalleryPhotos, useClubProfileScrollData,
-- useProfileVideos). A change of order there is a change here.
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
REVOKE ALL ON FUNCTION public.file_hold_profile_items(uuid) FROM PUBLIC, anon, authenticated;

-- What a report is about, as a subject of a hold. A report about a profile
-- does not say which photo or video, so it has none.
CREATE OR REPLACE FUNCTION public.file_hold_subject(p_report_id uuid, OUT subject text, OUT subject_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
BEGIN
  SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;
  subject := CASE r.content_type WHEN 'post' THEN 'post' WHEN 'video' THEN 'video' WHEN 'opportunity' THEN 'opportunity_cover' END;
  subject_id := CASE WHEN subject IS NOT NULL THEN r.content_id END;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_subject(uuid) FROM PUBLIC, anon, authenticated;

-- What is still public of the same post, photo or cover: of what was held, and
-- of what the report is about when it says it (a report about a profile does not). Only stored files at
-- their public address are listed, so after a hold this must be empty.
CREATE OR REPLACE FUNCTION public.file_hold_still_public(p_hold_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(DISTINCT t.what), '[]'::jsonb)
    FROM file_holds h
    LEFT JOIN user_reports r ON r.id = h.report_id
   CROSS JOIN LATERAL (
     SELECT h.subject AS subject, h.subject_id AS subject_id WHERE h.subject <> 'files'
     UNION
     SELECT s.subject, s.subject_id FROM file_hold_subject(r.id) s WHERE r.id IS NOT NULL
   ) c
   CROSS JOIN LATERAL file_hold_targets(c.subject, c.subject_id) t
   WHERE h.id = p_hold_id
     AND (t.bucket_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.active AND f.stream_uid = t.stream_uid))
$$;
REVOKE ALL ON FUNCTION public.file_hold_still_public(uuid) FROM PUBLIC, anon, authenticated;

-- A hold and its files, for the server function.
CREATE OR REPLACE FUNCTION public.file_hold_get(p_hold_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT to_jsonb(h) || jsonb_build_object(
    'seconds_held', extract(epoch FROM now() - h.held_at)::int,
    'seconds_since_purge', extract(epoch FROM now() - h.copies_purged_at)::int,
    'still_public', file_hold_still_public(h.id),
    'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'what', f.what, 'bucket_id', f.bucket_id, 'object_path', f.object_path, 'stream_uid', f.stream_uid,
                               -- Already in the private bucket: a half-done attempt can be repeated.
                               'kept', f.bucket_id IS NOT NULL AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND o.name = f.hold_id::text || '/' || f.id::text)) ORDER BY f.what), '[]'::jsonb)
                FROM file_hold_files f WHERE f.hold_id = h.id))
    FROM file_holds h WHERE h.id = p_hold_id
$$;
REVOKE ALL ON FUNCTION public.file_hold_get(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_get(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Hold. start writes the record, the server function moves the files, finish
-- looks at what is really stored: it does not take the function's word for it.
--
-- What to hold, in this order: p_files (explicit addresses, the fallback),
-- p_subject with p_subject_id, or what the report is about.
-- ---------------------------------------------------------------------------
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
REVOKE ALL ON FUNCTION public.file_hold_start(uuid, uuid, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_start(uuid, uuid, text, uuid, jsonb) TO service_role;

-- Where each stored file of a hold really is.
CREATE OR REPLACE FUNCTION public.file_hold_places(p_hold_id uuid)
RETURNS TABLE (what text, kept boolean, public_now boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT f.what,
         EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND o.name = f.hold_id::text || '/' || f.id::text),
         EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = f.bucket_id AND o.name = f.object_path)
    FROM file_hold_files f WHERE f.hold_id = p_hold_id AND f.bucket_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.file_hold_places(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.file_hold_finish(p_hold_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_state text;
  v_total int; v_ok int; v_kept int; v_left jsonb;
BEGIN
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.state <> 'holding' THEN RETURN jsonb_build_object('state', h.state, 'left', '[]'::jsonb); END IF;
  SELECT count(*), count(*) FILTER (WHERE kept AND NOT public_now), count(*) FILTER (WHERE kept),
         coalesce(jsonb_agg(what) FILTER (WHERE NOT (kept AND NOT public_now)), '[]'::jsonb)
    INTO v_total, v_ok, v_kept, v_left FROM file_hold_places(h.id);
  IF v_ok = v_total THEN
    v_state := 'held';
    UPDATE file_holds SET state = 'held', held_at = now() WHERE id = h.id;
  ELSIF v_kept = 0 THEN
    -- All or nothing: nothing was moved, or it was put back. Ask again.
    v_state := 'failed';
    UPDATE file_hold_files SET active = false WHERE hold_id = h.id;
    UPDATE file_holds SET state = 'failed' WHERE id = h.id;
  ELSE
    -- Some are kept and some are not: still protected, for a person to look at.
    v_state := 'holding';
  END IF;
  RETURN jsonb_build_object('state', v_state, 'left', v_left, 'still_public', file_hold_still_public(h.id));
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_finish(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_finish(uuid) TO service_role;

-- Written after asking for every copy at its old address. p_purged: true when
-- the copies were told to go just now, false when that failed, null when it was not asked.
CREATE OR REPLACE FUNCTION public.file_hold_copies(p_hold_id uuid, p_all_closed boolean, p_purged boolean DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE file_holds
     SET copies_closed_at = CASE WHEN p_all_closed THEN coalesce(copies_closed_at, now()) END,
         copies_purged_at = CASE WHEN p_purged IS NULL THEN copies_purged_at WHEN p_purged THEN now() END
   WHERE id = p_hold_id AND state = 'held'
$$;
REVOKE ALL ON FUNCTION public.file_hold_copies(uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_copies(uuid, boolean, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- Release. The table refuses "return" when the authority says delete, "delete"
-- for the other two reasons, an authority's answer without its date, and "not
-- illegal" without the founder's "it does not break our rules".
-- ---------------------------------------------------------------------------

-- Does something a member can see still show the file at this address? The
-- nightly sweep's references (20261202120000), without the ones it keeps only to
-- undo a takedown. Any other bucket: no, so the file stays held.
CREATE OR REPLACE FUNCTION public.file_address_in_use(p_bucket text, p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE p_bucket
    WHEN 'user-posts' THEN EXISTS (
      SELECT 1 FROM user_posts up WHERE up.deleted_at IS NULL AND p_path IN (SELECT user_post_media_paths(up.images)))
    WHEN 'avatars' THEN EXISTS (
      SELECT 1 FROM profiles p WHERE p_path IN (
        extract_storage_path(p.avatar_url, 'avatars'), extract_storage_path(p.avatar_full_url, 'avatars'),
        regexp_replace(extract_storage_path(p.avatar_url, 'avatars'), '/(crest|logo)_fit_([0-9]+\.[A-Za-z]+)$', '/\1_orig_\2')))
    WHEN 'gallery' THEN EXISTS (SELECT 1 FROM gallery_photos g WHERE extract_storage_path(g.photo_url, 'gallery') = p_path)
    WHEN 'club-media' THEN EXISTS (SELECT 1 FROM club_media m WHERE extract_storage_path(m.file_url, 'club-media') = p_path)
    WHEN 'journey' THEN EXISTS (SELECT 1 FROM career_history c WHERE extract_storage_path(c.image_url, 'journey') = p_path)
                     OR EXISTS (SELECT 1 FROM umpire_appointments a WHERE extract_storage_path(a.image_url, 'journey') = p_path)
    WHEN 'role-covers' THEN EXISTS (SELECT 1 FROM opportunities o WHERE extract_storage_path(o.cover_url, 'role-covers') = p_path)
    ELSE false
  END
$$;
REVOKE ALL ON FUNCTION public.file_address_in_use(text, text) FROM PUBLIC, anon, authenticated;

-- Returning makes the files public again, so every one of them must still have
-- a place that shows it: a post not deleted, the photo the profile still has, a
-- photo still in the gallery, a video its owner did not remove.
CREATE OR REPLACE FUNCTION public.file_hold_can_return(p_hold_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM file_hold_files f
     WHERE f.hold_id = p_hold_id
       AND NOT CASE WHEN f.stream_uid IS NULL THEN file_address_in_use(f.bucket_id, f.object_path)
                    ELSE EXISTS (SELECT 1 FROM player_videos v WHERE v.id = f.video_id AND v.status <> 'removed') END)
$$;
REVOKE ALL ON FUNCTION public.file_hold_can_return(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.file_hold_release_start(
  p_hold_id uuid, p_admin_id uuid, p_report_id uuid, p_result text, p_reason text,
  p_answer_date date DEFAULT NULL, p_breaks_rules boolean DEFAULT NULL, p_case_number text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.report_id IS DISTINCT FROM p_report_id THEN RAISE EXCEPTION 'The hold belongs to another report'; END IF;
  IF h.state NOT IN ('held', 'releasing') THEN RAISE EXCEPTION 'This hold is %, not held', h.state; END IF;
  IF p_result IS NULL OR p_reason IS NULL THEN RAISE EXCEPTION 'A result and a reason are required'; END IF;
  IF p_answer_date > (now() AT TIME ZONE 'utc')::date + 1 THEN RAISE EXCEPTION 'The answer date is in the future'; END IF;
  IF p_reason = 'authority_says_not_illegal' AND p_breaks_rules IS NULL THEN
    RAISE EXCEPTION 'The founder must first say whether it breaks our rules (breaks_rules)';
  END IF;
  IF p_reason = 'authority_says_not_illegal' AND p_breaks_rules THEN
    RAISE EXCEPTION 'It breaks our rules, so it does not go back: it stays held, and the content is taken down as usual';
  END IF;
  IF p_result = 'return' AND NOT coalesce(file_hold_can_return(h.id), false) THEN
    RAISE EXCEPTION 'The post, photo, video or account is gone, so nothing is published again: it stays held until the founder decides';
  END IF;
  IF h.state = 'releasing' AND (h.release_result, h.release_reason) IS DISTINCT FROM (p_result, p_reason) THEN
    RAISE EXCEPTION 'A different release of this hold is under way';
  END IF;
  UPDATE file_holds
     SET state = 'releasing', release_result = p_result, release_reason = p_reason, answer_date = p_answer_date,
         breaks_rules = p_breaks_rules, case_number = nullif(btrim(p_case_number), ''), released_by = p_admin_id
   WHERE id = h.id;
  RETURN file_hold_get(h.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text) TO service_role;

-- p_videos_deleted: Cloudflare's answer, the one thing the database cannot see.
CREATE OR REPLACE FUNCTION public.file_hold_release_finish(p_hold_id uuid, p_videos_deleted boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_state text;
  v_total int; v_kept int; v_back int; v_left jsonb; v_videos boolean; v_done boolean;
BEGIN
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.state <> 'releasing' THEN RETURN jsonb_build_object('state', h.state, 'left', '[]'::jsonb); END IF;
  SELECT count(*), count(*) FILTER (WHERE kept), count(*) FILTER (WHERE public_now AND NOT kept), coalesce(jsonb_agg(what) FILTER (WHERE kept), '[]'::jsonb)
    INTO v_total, v_kept, v_back, v_left FROM file_hold_places(h.id);
  v_videos := EXISTS (SELECT 1 FROM file_hold_files f WHERE f.hold_id = h.id AND f.stream_uid IS NOT NULL);
  v_done := CASE h.release_result WHEN 'return' THEN v_back = v_total ELSE v_kept = 0 AND (NOT v_videos OR p_videos_deleted) END;

  IF v_done THEN
    v_state := CASE h.release_result WHEN 'return' THEN 'returned' ELSE 'deleted' END;
    UPDATE file_hold_files SET active = false WHERE hold_id = h.id;
    UPDATE file_holds SET state = v_state, released_at = now() WHERE id = h.id;
    INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
    VALUES (h.released_by, 'release_file', 'file_hold', h.id,
            jsonb_build_object('report_id', h.report_id, 'result', h.release_result, 'reason', h.release_reason, 'answer_date', h.answer_date));
  ELSIF v_kept = v_total THEN
    -- Nothing happened: held exactly as before the attempt.
    v_state := 'held';
    UPDATE file_holds
       SET state = 'held', release_result = NULL, release_reason = NULL, answer_date = NULL, breaks_rules = NULL, case_number = NULL, released_by = NULL
     WHERE id = h.id;
  ELSE
    -- Part done: the same release is asked again to finish it.
    v_state := 'releasing';
  END IF;
  RETURN jsonb_build_object('state', v_state, 'left', v_left);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_release_finish(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_finish(uuid, boolean) TO service_role;

-- Nothing may even queue a held file for deletion.
ALTER TABLE public.storage_cleanup_queue DROP CONSTRAINT IF EXISTS storage_cleanup_queue_not_held;
ALTER TABLE public.storage_cleanup_queue ADD CONSTRAINT storage_cleanup_queue_not_held CHECK (bucket_id <> 'held-files');

-- Same as 20261225130000, plus the lines about held files.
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

-- Same as 20261223220000, except that a report with a hold is not purged.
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

  DELETE FROM user_reports r WHERE r.purge_after IS NOT NULL AND r.purge_after <= v_now
     AND public.report_held_since(r.id) IS NULL;
  GET DIAGNOSTICS v_reports = ROW_COUNT;

  DELETE FROM deleted_reported_accounts d
   WHERE (d.deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_reports r WHERE r.deleted_target_id = d.id))
      -- A hash staged for a deletion that never completed.
      OR (d.deleted_at IS NULL AND d.staged_at < v_now - interval '1 day');
  GET DIAGNOSTICS v_identities = ROW_COUNT;

  RETURN jsonb_build_object('reports_purged', v_reports, 'identities_purged', v_identities);
END;
$$;

-- Same as before, plus held_since: the sheet says it in one line.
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
    'can_takedown', v_takedown,
    'held_since', public.report_held_since(r.id)
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- For Seguridad: how many cases, since when, and the oldest one's report to
-- open it. A closed report is in no list, so this is what shows a held case.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_file_holds()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  SELECT jsonb_build_object('cases', count(*), 'oldest_at', min(h.held_at), 'report_id', (array_agg(h.report_id ORDER BY h.held_at))[1])
    INTO v FROM file_holds h WHERE h.state IN ('holding', 'held', 'releasing');
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_file_holds() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_file_holds() TO authenticated;

-- ---------------------------------------------------------------------------
-- The reminder: 30 days after the hold and every 30 days, one email per case
-- to the admin address. Nothing is deleted or released by it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.queue_file_hold_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient text;
  v_n integer := 0;
  h record;
BEGIN
  SELECT value INTO v_recipient FROM app_settings WHERE key = 'admin_digest_email';
  IF coalesce(v_recipient, '') = '' THEN RETURN 0; END IF;
  FOR h IN
    SELECT x.id, x.report_id, x.held_at FROM file_holds x
     WHERE x.state IN ('holding', 'held', 'releasing') AND coalesce(x.last_reminded_at, x.held_at) <= now() - interval '30 days'
       FOR UPDATE
  LOOP
    INSERT INTO admin_digest_queue (recipient, payload)
    VALUES (v_recipient, jsonb_build_object('kind', 'file_hold_reminder', 'report_id', h.report_id, 'held_since', h.held_at));
    UPDATE file_holds SET last_reminded_at = now() WHERE id = h.id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_file_hold_reminders() FROM PUBLIC, anon, authenticated, service_role;

DO $$ BEGIN PERFORM cron.schedule('file_hold_reminders_daily', '40 11 * * *', 'SELECT public.queue_file_hold_reminders();'); END $$;

-- ---------------------------------------------------------------------------
-- How engineering runs it: from the database, so no key is handled by hand.
-- The answer is read in net._http_response by the returned id.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_file_hold(p_body jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'supabase_project_url' ORDER BY created_at DESC LIMIT 1;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'supabase_service_role_key' ORDER BY created_at DESC LIMIT 1;
  IF v_url IS NULL OR v_key IS NULL THEN
    RAISE EXCEPTION 'vault secrets supabase_project_url / supabase_service_role_key not set';
  END IF;
  RETURN net.http_post(
    url     := rtrim(v_url, '/') || '/functions/v1/file-hold',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body    := p_body,
    timeout_milliseconds := 60000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.run_file_hold(jsonb) FROM PUBLIC, anon, authenticated, service_role;
