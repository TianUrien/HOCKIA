-- Hold one file: hide a single stored file without deleting it.
--
-- For a serious case (first version: suspected sexual content of a minor).
-- The file's public address stops working, the file still exists, and nobody
-- opens it. The founder decides and engineering runs it; no button in the
-- portal. Steps: docs/engineering/operations.md, "Hold one file".
--
--   * A stored file is moved to a private bucket no one but the server can
--     read, under the hold's own id.
--   * A video stays where it is (Cloudflare Stream, signed links only): no new
--     link is issued and no deletion path may remove it.
--   * The log holds ids, addresses, dates and fixed values. Never free text.
--   * A hold ends in one of three ways, each with its own rule. No date ends
--     it: after 30 days, and every 30 days, the founder gets a reminder.

INSERT INTO storage.buckets (id, name, public) VALUES ('held-files', 'held-files', false)
ON CONFLICT (id) DO UPDATE SET public = false;
-- No access rule is written for this bucket on purpose: with none, members and
-- visitors can neither read, list, write nor delete in it.

CREATE TABLE IF NOT EXISTS public.file_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- No foreign keys: the hold outlives the report's account, the post and the admin.
  report_id uuid,
  kind text NOT NULL CHECK (kind IN ('file', 'video')),
  bucket_id text,
  object_path text,
  object_id uuid,
  video_id uuid,
  stream_uid text,
  state text NOT NULL DEFAULT 'holding' CHECK (state IN ('holding', 'held', 'releasing', 'returned', 'deleted', 'failed')),
  held_by uuid NOT NULL,
  held_at timestamptz NOT NULL DEFAULT now(),
  last_reminded_at timestamptz,
  release_result text CHECK (release_result IN ('return', 'delete')),
  release_reason text CHECK (release_reason IN ('authority_says_delete', 'authority_says_not_illegal', 'wrong_file')),
  answer_date date,
  case_number text CHECK (case_number IS NULL OR case_number ~ '^[A-Za-z0-9./_-]{1,40}$'),
  released_by uuid,
  released_at timestamptz,
  CONSTRAINT file_holds_what CHECK (
    (kind = 'file' AND bucket_id IS NOT NULL AND object_path IS NOT NULL AND bucket_id <> 'held-files' AND stream_uid IS NULL)
    OR (kind = 'video' AND stream_uid IS NOT NULL AND video_id IS NOT NULL AND bucket_id IS NULL)),
  CONSTRAINT file_holds_release_rule CHECK (
    release_reason IS NULL AND release_result IS NULL
    OR (release_reason = 'authority_says_delete' AND release_result = 'delete' AND answer_date IS NOT NULL)
    OR (release_reason = 'authority_says_not_illegal' AND release_result = 'return' AND answer_date IS NOT NULL)
    OR (release_reason = 'wrong_file' AND release_result = 'return'))
);
CREATE UNIQUE INDEX IF NOT EXISTS file_holds_one_per_file ON public.file_holds (bucket_id, object_path)
  WHERE kind = 'file' AND released_at IS NULL AND state <> 'failed';
CREATE UNIQUE INDEX IF NOT EXISTS file_holds_one_per_video ON public.file_holds (stream_uid)
  WHERE kind = 'video' AND released_at IS NULL AND state <> 'failed';
CREATE INDEX IF NOT EXISTS file_holds_report_idx ON public.file_holds (report_id);
ALTER TABLE public.file_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.file_holds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.file_holds TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.file_holds FROM service_role;

CREATE OR REPLACE FUNCTION public.report_has_held_file(p_report_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM file_holds h WHERE h.report_id = p_report_id AND h.released_at IS NULL AND h.state <> 'failed')
$$;
REVOKE ALL ON FUNCTION public.report_has_held_file(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The files behind a report, by address. Nobody opens anything to find them.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.file_hold_candidates(p_report_id uuid)
RETURNS TABLE (what text, bucket_id text, object_path text, video_id uuid, file_exists boolean, uploaded_at timestamptz, held boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  r record;
BEGIN
  SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;

  RETURN QUERY
  WITH refs(what, bucket, path, vid) AS (
    SELECT 'post photo ' || i.n || CASE WHEN k.key = 'thumb_url' THEN ' (small)' ELSE '' END, 'user-posts',
           extract_storage_path(i.img->>k.key, 'user-posts'), NULL::uuid
      FROM user_posts up
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(up.images) = 'array' THEN up.images ELSE '[]'::jsonb END) WITH ORDINALITY AS i(img, n)
      CROSS JOIN (VALUES ('url'), ('thumb_url')) AS k(key)
     WHERE r.content_type = 'post' AND up.id = r.content_id
    UNION ALL
    SELECT 'post video ' || i.n, NULL, NULL, v.id
      FROM user_posts up
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(up.images) = 'array' THEN up.images ELSE '[]'::jsonb END) WITH ORDINALITY AS i(img, n)
      JOIN player_videos v ON v.id::text = i.img->>'video_id'
     WHERE r.content_type = 'post' AND up.id = r.content_id
    UNION ALL
    SELECT 'reported video', NULL, NULL, v.id FROM player_videos v WHERE r.content_type = 'video' AND v.id = r.content_id
    UNION ALL
    SELECT 'opportunity cover', 'role-covers', extract_storage_path(o.cover_url, 'role-covers'), NULL
      FROM opportunities o WHERE r.content_type = 'opportunity' AND o.id = r.content_id
    UNION ALL
    SELECT 'profile photo', 'avatars', extract_storage_path(p.avatar_url, 'avatars'), NULL
      FROM profiles p WHERE r.content_type = 'user' AND p.id = r.target_id
    UNION ALL
    SELECT 'profile photo (full)', 'avatars', extract_storage_path(p.avatar_full_url, 'avatars'), NULL
      FROM profiles p WHERE r.content_type = 'user' AND p.id = r.target_id
    UNION ALL
    SELECT 'gallery photo ' || row_number() OVER (ORDER BY g.order_index, g.created_at), 'gallery', extract_storage_path(g.photo_url, 'gallery'), NULL
      FROM gallery_photos g WHERE r.content_type = 'user' AND g.user_id = r.target_id
    UNION ALL
    SELECT 'club photo ' || row_number() OVER (ORDER BY c.order_index, c.created_at), 'club-media', extract_storage_path(c.file_url, 'club-media'), NULL
      FROM club_media c WHERE r.content_type = 'user' AND c.club_id = r.target_id
    UNION ALL
    SELECT 'profile video (' || v.kind || ')', NULL, NULL, v.id
      FROM player_videos v WHERE r.content_type = 'user' AND v.user_id = r.target_id AND v.kind <> 'post'
  )
  SELECT DISTINCT ON (f.what, f.path, f.vid)
         f.what, f.bucket, f.path, f.vid,
         CASE WHEN f.vid IS NOT NULL THEN v.cf_uid IS NOT NULL ELSE o.id IS NOT NULL END,
         coalesce(o.created_at, v.created_at),
         EXISTS (SELECT 1 FROM file_holds h WHERE h.released_at IS NULL AND h.state <> 'failed'
                    AND ((h.bucket_id = f.bucket AND h.object_path = f.path) OR h.video_id = f.vid))
    FROM refs f
    LEFT JOIN storage.objects o ON o.bucket_id = f.bucket AND o.name = f.path
    LEFT JOIN player_videos v ON v.id = f.vid
   WHERE f.path IS NOT NULL OR f.vid IS NOT NULL
   ORDER BY f.what, f.path, f.vid;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_candidates(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_candidates(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Hold. start writes the row, the server function moves the file, finish looks
-- at what is really stored: it does not take the function's word for it.
-- ---------------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.file_hold_start(
  p_admin_id uuid, p_report_id uuid DEFAULT NULL, p_bucket text DEFAULT NULL, p_path text DEFAULT NULL, p_video_id uuid DEFAULT NULL)
RETURNS public.file_holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_object uuid;
  v_uid text;
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  IF p_report_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_reports r WHERE r.id = p_report_id) THEN
    RAISE EXCEPTION 'Report not found';
  END IF;
  IF (p_video_id IS NULL) = (p_bucket IS NULL OR p_path IS NULL) THEN
    RAISE EXCEPTION 'Give a bucket and a path, or a video id';
  END IF;

  IF p_video_id IS NOT NULL THEN
    SELECT v.cf_uid INTO v_uid FROM player_videos v WHERE v.id = p_video_id;
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Video not found'; END IF;
    SELECT * INTO h FROM file_holds x WHERE x.stream_uid = v_uid AND x.released_at IS NULL AND x.state <> 'failed';
    IF FOUND THEN RETURN h; END IF;
    INSERT INTO file_holds (report_id, kind, video_id, stream_uid, state, held_by)
    VALUES (p_report_id, 'video', p_video_id, v_uid, 'held', p_admin_id) RETURNING * INTO h;
  ELSE
    SELECT * INTO h FROM file_holds x
     WHERE x.bucket_id = p_bucket AND x.object_path = p_path AND x.released_at IS NULL AND x.state <> 'failed';
    IF FOUND THEN RETURN h; END IF;
    SELECT o.id INTO v_object FROM storage.objects o WHERE o.bucket_id = p_bucket AND o.name = p_path;
    IF v_object IS NULL THEN RAISE EXCEPTION 'File not found'; END IF;
    INSERT INTO file_holds (report_id, kind, bucket_id, object_path, object_id, held_by)
    VALUES (p_report_id, 'file', p_bucket, p_path, v_object, p_admin_id) RETURNING * INTO h;
  END IF;

  -- The report stays open while a file of it is held.
  UPDATE user_reports SET status = 'reviewed' WHERE id = p_report_id AND status IN ('resolved', 'dismissed');
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (p_admin_id, 'hold_file', 'file_hold', h.id, jsonb_build_object('report_id', p_report_id, 'kind', h.kind));
  RETURN h;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_start(uuid, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_start(uuid, uuid, text, text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.file_hold_finish(p_hold_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_kept boolean;
  v_public boolean;
BEGIN
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.kind = 'video' OR h.state <> 'holding' THEN RETURN h.state; END IF;
  v_kept := EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND o.name = h.id::text);
  v_public := EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = h.bucket_id AND o.name = h.object_path);
  IF v_kept AND NOT v_public THEN
    UPDATE file_holds SET state = 'held', held_at = now() WHERE id = h.id;
    RETURN 'held';
  ELSIF NOT v_kept THEN
    -- Nothing was moved. The row stays as a record; the hold can be asked again.
    UPDATE file_holds SET state = 'failed' WHERE id = h.id;
    RETURN 'failed';
  END IF;
  -- In both places: stays "holding" and protected, for a person to look at.
  RETURN 'holding';
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_finish(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_finish(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Release. The table's rule refuses "return" when the authority says delete,
-- "delete" for the other two reasons, and either without the answer's date.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.file_hold_release_start(
  p_hold_id uuid, p_admin_id uuid, p_report_id uuid, p_result text, p_reason text, p_answer_date date DEFAULT NULL, p_case_number text DEFAULT NULL)
RETURNS public.file_holds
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
  IF h.state = 'releasing' AND (h.release_result, h.release_reason) IS DISTINCT FROM (p_result, p_reason) THEN
    RAISE EXCEPTION 'A different release of this file is under way';
  END IF;
  UPDATE file_holds
     SET state = 'releasing', release_result = p_result, release_reason = p_reason,
         answer_date = p_answer_date, case_number = nullif(btrim(p_case_number), ''), released_by = p_admin_id
   WHERE id = h.id RETURNING * INTO h;
  RETURN h;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, text) TO service_role;

-- p_video_deleted: Cloudflare's answer, the one thing the database cannot see.
CREATE OR REPLACE FUNCTION public.file_hold_release_finish(p_hold_id uuid, p_video_deleted boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_kept boolean;
  v_public boolean;
  v_done boolean;
BEGIN
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.state <> 'releasing' THEN RETURN h.state; END IF;
  IF h.kind = 'video' THEN
    v_done := h.release_result = 'return' OR p_video_deleted;
  ELSE
    v_kept := EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND o.name = h.id::text);
    v_public := EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = h.bucket_id AND o.name = h.object_path);
    v_done := NOT v_kept AND (h.release_result = 'delete' OR v_public);
  END IF;
  IF NOT coalesce(v_done, false) THEN
    -- Not done: the file is still held, exactly as before the attempt.
    UPDATE file_holds
       SET state = 'held', release_result = NULL, release_reason = NULL, answer_date = NULL, case_number = NULL, released_by = NULL
     WHERE id = h.id;
    RETURN 'held';
  END IF;

  UPDATE file_holds SET state = CASE h.release_result WHEN 'return' THEN 'returned' ELSE 'deleted' END, released_at = now() WHERE id = h.id;
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (h.released_by, 'release_file', 'file_hold', h.id,
          jsonb_build_object('report_id', h.report_id, 'result', h.release_result, 'reason', h.release_reason, 'answer_date', h.answer_date));
  -- Last held file of a report that was already reviewed: it can close now.
  UPDATE user_reports SET status = 'resolved' WHERE id = h.report_id AND status = 'reviewed' AND NOT report_has_held_file(h.report_id);
  RETURN CASE h.release_result WHEN 'return' THEN 'returned' ELSE 'deleted' END;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_release_finish(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_finish(uuid, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- A report with a held file is not closed: blocking the account or taking the
-- post down still works, and the report stays "reviewed" until the release.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.keep_report_open_while_held()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.report_has_held_file(NEW.id) THEN
    NEW.status := 'reviewed';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_report_open_while_held() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_keep_report_open_while_held ON public.user_reports;
CREATE TRIGGER trg_keep_report_open_while_held
  BEFORE UPDATE OF status ON public.user_reports
  FOR EACH ROW
  WHEN (NEW.status IN ('resolved', 'dismissed'))
  EXECUTE FUNCTION public.keep_report_open_while_held();

-- Nothing may even queue a held file for deletion.
ALTER TABLE public.storage_cleanup_queue DROP CONSTRAINT IF EXISTS storage_cleanup_queue_not_held;
ALTER TABLE public.storage_cleanup_queue ADD CONSTRAINT storage_cleanup_queue_not_held CHECK (bucket_id <> 'held-files');

-- Same as 20261225130000, plus the two lines about held files.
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
    AND NOT EXISTS (SELECT 1 FROM file_holds h WHERE h.released_at IS NULL AND h.state <> 'failed'
                       AND h.bucket_id = q.bucket_id AND h.object_path = q.object_path)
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

-- Same as 20261223220000, except that a report with a held file is not purged.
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
     AND NOT public.report_has_held_file(r.id);
  GET DIAGNOSTICS v_reports = ROW_COUNT;

  DELETE FROM deleted_reported_accounts d
   WHERE (d.deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_reports r WHERE r.deleted_target_id = d.id))
      -- A hash staged for a deletion that never completed.
      OR (d.deleted_at IS NULL AND d.staged_at < v_now - interval '1 day');
  GET DIAGNOSTICS v_identities = ROW_COUNT;

  RETURN jsonb_build_object('reports_purged', v_reports, 'identities_purged', v_identities);
END;
$$;

-- Same as before, plus held_file: the sheet says it in one line.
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
    'held_file', public.report_has_held_file(r.id)
  );
END;
$$;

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

-- ---------------------------------------------------------------------------
-- The reminder: 30 days after the hold and every 30 days, one email per
-- report to the admin address. Nothing is deleted or released by it.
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
  g record;
BEGIN
  SELECT value INTO v_recipient FROM app_settings WHERE key = 'admin_digest_email';
  IF coalesce(v_recipient, '') = '' THEN RETURN 0; END IF;
  FOR g IN
    SELECT h.report_id, min(h.held_at) AS since, count(*)::int AS files, array_agg(h.id) AS ids
      FROM file_holds h
     WHERE h.released_at IS NULL AND h.state <> 'failed'
       AND coalesce(h.last_reminded_at, h.held_at) <= now() - interval '30 days'
     GROUP BY h.report_id
  LOOP
    INSERT INTO admin_digest_queue (recipient, payload)
    VALUES (v_recipient, jsonb_build_object('kind', 'file_hold_reminder', 'report_id', g.report_id, 'held_since', g.since, 'files', g.files));
    UPDATE file_holds SET last_reminded_at = now() WHERE id = ANY (g.ids);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_file_hold_reminders() FROM PUBLIC, anon, authenticated, service_role;

DO $$ BEGIN PERFORM cron.schedule('file_hold_reminders_daily', '40 11 * * *', 'SELECT public.queue_file_hold_reminders();'); END $$;
