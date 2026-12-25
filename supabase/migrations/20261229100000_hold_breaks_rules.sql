-- Not illegal, but it breaks our rules (founder approved in the legal session,
-- 2026-12-25). Extends 20261228100000. Steps: docs/engineering/operations.md,
-- "Hold one file".
--
--   * The founder's decision starts 30 days. That day whatever shows the files
--     comes down: the post, the video, the cover or the photo's own place. The
--     files stay private, then storage-cleanup deletes them.
--   * Undo, within those days: back to "held". Nothing is published. What was
--     taken down goes back only if the hold later ends with "return".
--   * Two cases that had no way out: the database cannot tell who removed a file
--     (deleted on the founder's word, with its own mark), and only some files
--     are still shown (each file by its own rule, asked by name).

ALTER TABLE public.file_holds ADD COLUMN IF NOT EXISTS delete_on date;
ALTER TABLE public.file_holds ADD COLUMN IF NOT EXISTS founder_decided boolean;
-- Where the private copy sits, when the file now belongs to another hold.
ALTER TABLE public.file_hold_files ADD COLUMN IF NOT EXISTS folder uuid;

ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_state_check;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_state_check CHECK (state IN ('holding', 'held', 'waiting', 'releasing', 'returned', 'deleted', 'failed'));
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_release_rule;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_release_rule CHECK (
    release_reason IS NULL AND release_result IS NULL
    OR (release_reason = 'authority_says_delete' AND release_result = 'delete' AND answer_date IS NOT NULL)
    OR (release_reason = 'authority_says_not_illegal' AND answer_date IS NOT NULL AND breaks_rules IS TRUE AND release_result = 'delete'
        AND (delete_on IS NOT NULL OR original_gone IS TRUE))
    OR (release_reason = 'authority_says_not_illegal' AND answer_date IS NOT NULL AND breaks_rules IS FALSE
        AND (release_result = 'return' OR original_gone IS TRUE OR founder_decided IS TRUE))
    OR (release_reason = 'wrong_file' AND (release_result = 'return' OR original_gone IS TRUE OR founder_decided IS TRUE)));
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_waiting;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_waiting CHECK (state <> 'waiting' OR (breaks_rules IS TRUE AND delete_on IS NOT NULL));

-- What we took down for a hold, to put it back if it ever returns. Emptied when
-- the hold ends. No access rule: only these functions read it.
CREATE TABLE IF NOT EXISTS public.file_hold_taken (
  file_id uuid NOT NULL REFERENCES public.file_hold_files(id) ON DELETE CASCADE,
  place text NOT NULL CHECK (place IN ('user_posts', 'profiles', 'world_clubs', 'gallery_photos', 'club_media', 'career_history', 'umpire_appointments', 'opportunities', 'player_videos')),
  place_id uuid NOT NULL,
  saved jsonb NOT NULL DEFAULT '{}'::jsonb,
  takedown_id uuid,
  PRIMARY KEY (file_id, place, place_id)
);
ALTER TABLE public.file_hold_taken ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.file_hold_taken FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Removed by its owner before anybody held it: already known, so the hold
-- starts knowing it. Same rule as for held files: written when it happens, and
-- only when the signed-in member is the owner.
-- ---------------------------------------------------------------------------
ALTER TABLE public.reported_profile_photos ADD COLUMN IF NOT EXISTS changed_by_owner_at timestamptz;

CREATE OR REPLACE FUNCTION public.note_owner_changed_reported_photo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS DISTINCT FROM OLD.id THEN RETURN NULL; END IF;
  UPDATE reported_profile_photos k SET changed_by_owner_at = now()
   WHERE k.changed_by_owner_at IS NULL
     AND k.object_path IN (
       extract_storage_path(OLD.avatar_url, 'avatars'), extract_storage_path(OLD.avatar_full_url, 'avatars'),
       regexp_replace(extract_storage_path(OLD.avatar_url, 'avatars'), '/(crest|logo)_fit_([0-9]+\.[A-Za-z]+)$', '/\1_orig_\2'))
     AND NOT file_address_in_use('avatars', k.object_path);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Changing a photo never fails because of this.
  RAISE WARNING 'note_owner_changed_reported_photo: %', SQLSTATE;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.note_owner_changed_reported_photo() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_note_reported_photo_changed ON public.profiles;
CREATE TRIGGER trg_note_reported_photo_changed AFTER UPDATE OF avatar_url, avatar_full_url ON public.profiles
  FOR EACH ROW WHEN (OLD.avatar_url IS DISTINCT FROM NEW.avatar_url OR OLD.avatar_full_url IS DISTINCT FROM NEW.avatar_full_url)
  EXECUTE FUNCTION public.note_owner_changed_reported_photo();

CREATE OR REPLACE FUNCTION public.file_hold_known_owner_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.stream_uid IS NOT NULL THEN
    SELECT k.created_at INTO NEW.owner_removed_at FROM kept_videos k
     WHERE k.stream_uid = NEW.stream_uid AND k.reason = 'owner' AND NOT held_video_in_use(k.video_id);
  ELSIF NEW.bucket_id = 'avatars' AND NOT file_address_in_use('avatars', NEW.object_path) THEN
    SELECT min(k.changed_by_owner_at) INTO NEW.owner_removed_at FROM reported_profile_photos k WHERE k.object_path = NEW.object_path;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_known_owner_removal() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_file_hold_known_owner_removal ON public.file_hold_files;
CREATE TRIGGER trg_file_hold_known_owner_removal BEFORE INSERT ON public.file_hold_files FOR EACH ROW EXECUTE FUNCTION public.file_hold_known_owner_removal();

-- there: something shows it, or we took that down and it can go back.
-- gone: its owner removed it, or the account is gone. unclear: nobody can say.
CREATE OR REPLACE FUNCTION public.file_hold_file_place(p_file_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN CASE WHEN f.stream_uid IS NULL THEN file_address_in_use(f.bucket_id, f.object_path) ELSE held_video_in_use(f.video_id) END THEN 'there'
    WHEN EXISTS (
      SELECT 1 FROM file_hold_taken t WHERE t.file_id = f.id AND CASE t.place
        WHEN 'user_posts' THEN EXISTS (SELECT 1 FROM user_posts x JOIN content_takedowns ct ON ct.id = t.takedown_id WHERE x.id = t.place_id AND x.deleted_at = ct.created_at AND ct.restored_at IS NULL)
        WHEN 'profiles' THEN EXISTS (SELECT 1 FROM profiles x WHERE x.id = t.place_id AND x.avatar_url IS NULL)
        WHEN 'gallery_photos' THEN EXISTS (SELECT 1 FROM profiles x WHERE x.id = (t.saved->>'user_id')::uuid)
        WHEN 'club_media' THEN EXISTS (SELECT 1 FROM profiles x WHERE x.id = (t.saved->>'club_id')::uuid)
        WHEN 'career_history' THEN EXISTS (SELECT 1 FROM career_history x WHERE x.id = t.place_id AND x.image_url IS NULL)
        WHEN 'umpire_appointments' THEN EXISTS (SELECT 1 FROM umpire_appointments x WHERE x.id = t.place_id AND x.image_url IS NULL)
        WHEN 'opportunities' THEN EXISTS (SELECT 1 FROM opportunities x WHERE x.id = t.place_id AND x.cover_url IS NULL)
        WHEN 'player_videos' THEN EXISTS (SELECT 1 FROM player_videos x WHERE x.id = t.place_id AND x.status = 'removed')
        ELSE false END) THEN 'there'
    WHEN f.owner_removed_at IS NOT NULL OR (h.account_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = h.account_id)) THEN 'gone'
    ELSE 'unclear' END
  FROM file_hold_files f JOIN file_holds h ON h.id = f.hold_id WHERE f.id = p_file_id
$$;
REVOKE ALL ON FUNCTION public.file_hold_file_place(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.file_hold_original(p_hold_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH f AS (SELECT file_hold_file_place(x.id) AS place FROM file_hold_files x WHERE x.hold_id = p_hold_id)
  SELECT CASE WHEN bool_and(place = 'there') THEN 'there' WHEN bool_or(place = 'there') THEN 'partly' WHEN bool_and(place = 'gone') THEN 'gone' ELSE 'unclear' END FROM f
$$;
REVOKE ALL ON FUNCTION public.file_hold_original(uuid) FROM PUBLIC, anon, authenticated;

-- Same as before, plus the folder of the private copy.
CREATE OR REPLACE FUNCTION public.file_hold_places(p_hold_id uuid)
RETURNS TABLE (what text, kept boolean, public_now boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT f.what,
         EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND o.name = coalesce(f.folder, f.hold_id)::text || '/' || f.id::text),
         EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = f.bucket_id AND o.name = f.object_path)
    FROM file_hold_files f WHERE f.hold_id = p_hold_id AND f.bucket_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.file_hold_places(uuid) FROM PUBLIC, anon, authenticated;

-- Same as before, plus that folder and, for each file, whether it has a place to go back to.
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
                               'folder', coalesce(f.folder, f.hold_id), 'place', file_hold_file_place(f.id),
                               -- Already in the private bucket: a half-done attempt can be repeated.
                               'kept', f.bucket_id IS NOT NULL AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND o.name = coalesce(f.folder, f.hold_id)::text || '/' || f.id::text)) ORDER BY f.what), '[]'::jsonb)
                FROM file_hold_files f WHERE f.hold_id = h.id))
    FROM file_holds h WHERE h.id = p_hold_id
$$;
REVOKE ALL ON FUNCTION public.file_hold_get(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_get(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Takes down everything that shows a held file, and writes how to put it back.
-- No notice goes out. A post, a video and a cover get their usual takedown; a
-- photo has none, so its own row or address is kept here meanwhile.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.file_hold_take_down(p_hold_id uuid, p_admin_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_takedown uuid;
  r record;
BEGIN
  INSERT INTO file_hold_taken (file_id, place, place_id, saved)
  WITH f AS (SELECT * FROM file_hold_files x WHERE x.hold_id = p_hold_id AND x.active)
  SELECT f.id, 'user_posts', up.id, '{}'::jsonb FROM f JOIN user_posts up ON up.deleted_at IS NULL
     AND ((f.bucket_id = 'user-posts' AND f.object_path IN (SELECT user_post_media_paths(up.images)))
          OR (f.video_id IS NOT NULL AND up.images @> jsonb_build_array(jsonb_build_object('video_id', f.video_id::text))))
  UNION ALL
  SELECT f.id, 'profiles', p.id, jsonb_build_object('avatar_url', p.avatar_url, 'avatar_full_url', p.avatar_full_url)
    FROM f JOIN profiles p ON f.bucket_id = 'avatars' AND f.object_path IN (
      extract_storage_path(p.avatar_url, 'avatars'), extract_storage_path(p.avatar_full_url, 'avatars'),
      regexp_replace(extract_storage_path(p.avatar_url, 'avatars'), '/(crest|logo)_fit_([0-9]+\.[A-Za-z]+)$', '/\1_orig_\2'))
  UNION ALL
  SELECT f.id, 'world_clubs', w.id, jsonb_build_object('avatar_url', w.avatar_url)
    FROM f JOIN world_clubs w ON f.bucket_id = 'avatars' AND extract_storage_path(w.avatar_url, 'avatars') = f.object_path
  UNION ALL
  SELECT f.id, 'gallery_photos', g.id, to_jsonb(g) FROM f JOIN gallery_photos g ON f.bucket_id = 'gallery' AND extract_storage_path(g.photo_url, 'gallery') = f.object_path
  UNION ALL
  SELECT f.id, 'club_media', m.id, to_jsonb(m) FROM f JOIN club_media m ON f.bucket_id = 'club-media' AND extract_storage_path(m.file_url, 'club-media') = f.object_path
  UNION ALL
  SELECT f.id, 'career_history', c.id, jsonb_build_object('image_url', c.image_url) FROM f JOIN career_history c ON f.bucket_id = 'journey' AND extract_storage_path(c.image_url, 'journey') = f.object_path
  UNION ALL
  SELECT f.id, 'umpire_appointments', a.id, jsonb_build_object('image_url', a.image_url) FROM f JOIN umpire_appointments a ON f.bucket_id = 'journey' AND extract_storage_path(a.image_url, 'journey') = f.object_path
  UNION ALL
  SELECT f.id, 'opportunities', o.id, jsonb_build_object('cover_url', o.cover_url) FROM f JOIN opportunities o ON f.bucket_id = 'role-covers' AND extract_storage_path(o.cover_url, 'role-covers') = f.object_path
  UNION ALL
  SELECT f.id, 'player_videos', v.id, jsonb_build_object('status', v.status) FROM f JOIN player_videos v ON v.id = f.video_id AND v.status <> 'removed' AND v.kind <> 'post'
  ON CONFLICT DO NOTHING;

  FOR r IN SELECT DISTINCT t.place, t.place_id, t.saved FROM file_hold_taken t JOIN file_hold_files f ON f.id = t.file_id
            WHERE f.hold_id = p_hold_id AND t.takedown_id IS NULL LOOP
    v_takedown := NULL;
    CASE r.place
      WHEN 'user_posts' THEN
        UPDATE user_posts SET deleted_at = v_now WHERE id = r.place_id AND deleted_at IS NULL;
        INSERT INTO content_takedowns (content_type, content_id, author_id, admin_id, prior, notified_author, created_at)
        SELECT 'post', x.id, x.author_id, p_admin_id, '{}'::jsonb, false, v_now FROM user_posts x WHERE x.id = r.place_id RETURNING id INTO v_takedown;
      WHEN 'player_videos' THEN
        UPDATE player_videos SET status = 'removed', updated_at = v_now WHERE id = r.place_id;
        UPDATE home_feed_items SET deleted_at = v_now, metadata = metadata || jsonb_build_object('taken_down', true)
         WHERE item_type = 'video_added' AND metadata->>'video_id' = r.place_id::text AND deleted_at IS NULL;
        INSERT INTO content_takedowns (content_type, content_id, author_id, admin_id, prior, notified_author, created_at)
        SELECT 'video', x.id, x.user_id, p_admin_id, r.saved, false, v_now FROM player_videos x WHERE x.id = r.place_id RETURNING id INTO v_takedown;
      WHEN 'opportunities' THEN
        UPDATE opportunities SET cover_url = NULL WHERE id = r.place_id;
        INSERT INTO content_takedowns (content_type, content_id, author_id, admin_id, prior, notified_author, created_at)
        SELECT 'opportunity', x.id, x.club_id, p_admin_id, r.saved, false, v_now FROM opportunities x WHERE x.id = r.place_id RETURNING id INTO v_takedown;
      WHEN 'profiles' THEN UPDATE profiles SET avatar_url = NULL, avatar_full_url = NULL WHERE id = r.place_id AND avatar_url = r.saved->>'avatar_url';
      WHEN 'world_clubs' THEN UPDATE world_clubs SET avatar_url = NULL WHERE id = r.place_id AND avatar_url = r.saved->>'avatar_url';
      WHEN 'gallery_photos' THEN DELETE FROM gallery_photos WHERE id = r.place_id;
      WHEN 'club_media' THEN DELETE FROM club_media WHERE id = r.place_id;
      WHEN 'career_history' THEN UPDATE career_history SET image_url = NULL WHERE id = r.place_id AND image_url = r.saved->>'image_url';
      WHEN 'umpire_appointments' THEN UPDATE umpire_appointments SET image_url = NULL WHERE id = r.place_id AND image_url = r.saved->>'image_url';
    END CASE;
    IF v_takedown IS NOT NULL THEN
      UPDATE file_hold_taken t SET takedown_id = v_takedown FROM file_hold_files f WHERE f.id = t.file_id AND f.hold_id = p_hold_id AND t.place = r.place AND t.place_id = r.place_id;
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM file_hold_files f WHERE f.hold_id = p_hold_id
              AND CASE WHEN f.stream_uid IS NULL THEN file_address_in_use(f.bucket_id, f.object_path) ELSE held_video_in_use(f.video_id) END) THEN
    RAISE EXCEPTION 'Something still shows one of its files: nothing was decided';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_take_down(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The other way round, only when a hold ends with "return".
CREATE OR REPLACE FUNCTION public.file_hold_put_back(p_hold_id uuid, p_admin_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT DISTINCT t.place, t.place_id, t.saved, t.takedown_id FROM file_hold_taken t JOIN file_hold_files f ON f.id = t.file_id WHERE f.hold_id = p_hold_id LOOP
    CASE r.place
      WHEN 'user_posts' THEN UPDATE user_posts x SET deleted_at = NULL FROM content_takedowns ct WHERE x.id = r.place_id AND ct.id = r.takedown_id AND x.deleted_at = ct.created_at;
      WHEN 'player_videos' THEN
        UPDATE home_feed_items x SET deleted_at = NULL, metadata = metadata - 'taken_down' FROM content_takedowns ct
         WHERE ct.id = r.takedown_id AND x.item_type = 'video_added' AND x.metadata->>'video_id' = r.place_id::text AND x.deleted_at = ct.created_at;
        PERFORM set_config('hockia.restoring_content', 'on', true);
        UPDATE player_videos SET status = coalesce(r.saved->>'status', 'ready'), updated_at = timezone('utc', now()) WHERE id = r.place_id AND status = 'removed';
        PERFORM set_config('hockia.restoring_content', '', true);
      WHEN 'opportunities' THEN UPDATE opportunities SET cover_url = r.saved->>'cover_url' WHERE id = r.place_id AND cover_url IS NULL;
      WHEN 'profiles' THEN UPDATE profiles SET avatar_url = r.saved->>'avatar_url', avatar_full_url = r.saved->>'avatar_full_url' WHERE id = r.place_id AND avatar_url IS NULL;
      WHEN 'world_clubs' THEN UPDATE world_clubs SET avatar_url = r.saved->>'avatar_url' WHERE id = r.place_id AND avatar_url IS NULL;
      WHEN 'gallery_photos' THEN
        INSERT INTO gallery_photos SELECT * FROM jsonb_populate_record(NULL::gallery_photos, r.saved) ON CONFLICT DO NOTHING;
        -- It is not news: no "first photo" card in Home.
        DELETE FROM home_feed_items x WHERE x.item_type = 'milestone_achieved' AND x.metadata->>'milestone_type' = 'first_gallery_image'
           AND x.metadata->>'profile_id' = r.saved->>'user_id' AND x.metadata->>'image_url' = r.saved->>'photo_url';
      WHEN 'club_media' THEN INSERT INTO club_media SELECT * FROM jsonb_populate_record(NULL::club_media, r.saved) ON CONFLICT DO NOTHING;
      WHEN 'career_history' THEN UPDATE career_history SET image_url = r.saved->>'image_url' WHERE id = r.place_id AND image_url IS NULL;
      WHEN 'umpire_appointments' THEN UPDATE umpire_appointments SET image_url = r.saved->>'image_url' WHERE id = r.place_id AND image_url IS NULL;
    END CASE;
    UPDATE content_takedowns SET restored_at = timezone('utc', now()), restored_by = p_admin_id WHERE id = r.takedown_id AND restored_at IS NULL;
  END LOOP;
  -- Taking it down may have queued its files for the nightly clean-up.
  DELETE FROM storage_cleanup_queue q USING file_hold_files f
   WHERE f.hold_id = p_hold_id AND q.processed_at IS NULL AND q.bucket_id = f.bucket_id AND q.object_path = f.object_path
     AND EXISTS (SELECT 1 FROM file_hold_taken t WHERE t.file_id = f.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_put_back(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Ending a hold.
-- ---------------------------------------------------------------------------

-- Some files are still shown and some are not: the named ones become a hold of
-- their own, with the same report and the same date. The copies do not move.
CREATE OR REPLACE FUNCTION public.file_hold_split(p_hold_id uuid, p_admin_id uuid, p_file_ids uuid[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new uuid;
  v_n int;
BEGIN
  IF (SELECT h.state FROM file_holds h WHERE h.id = p_hold_id) <> 'held' OR file_hold_original(p_hold_id) <> 'partly' THEN
    RAISE EXCEPTION 'file_ids is only for a held case where some files are still shown and some are not';
  END IF;
  SELECT count(*) INTO v_n FROM file_hold_files f WHERE f.hold_id = p_hold_id AND f.id = ANY (p_file_ids);
  IF v_n = 0 OR v_n <> cardinality(p_file_ids) THEN RAISE EXCEPTION 'One of the file_ids is not in this hold'; END IF;
  INSERT INTO file_holds (report_id, subject, subject_id, account_id, state, held_by, held_at, copies_closed_at, copies_purged_at, last_reminded_at)
  SELECT h.report_id, h.subject, h.subject_id, h.account_id, 'held', h.held_by, h.held_at, h.copies_closed_at, h.copies_purged_at, h.last_reminded_at
    FROM file_holds h WHERE h.id = p_hold_id
  RETURNING id INTO v_new;
  UPDATE file_hold_files SET folder = coalesce(folder, hold_id), hold_id = v_new WHERE hold_id = p_hold_id AND id = ANY (p_file_ids);
  IF file_hold_original(v_new) = 'partly' THEN RAISE EXCEPTION 'The named files do not share the same case: name only the ones shown, or only the ones removed'; END IF;
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (p_admin_id, 'split_hold', 'file_hold', v_new, jsonb_build_object('from', p_hold_id, 'files', v_n));
  RETURN v_new;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_split(uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text);
CREATE OR REPLACE FUNCTION public.file_hold_release_start(
  p_hold_id uuid, p_admin_id uuid, p_report_id uuid, p_result text, p_reason text,
  p_answer_date date DEFAULT NULL, p_breaks_rules boolean DEFAULT NULL, p_case_number text DEFAULT NULL,
  p_founder_decided boolean DEFAULT NULL, p_file_ids uuid[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_place text;
  v_split uuid;
  v_breaks boolean := coalesce(p_reason = 'authority_says_not_illegal' AND p_breaks_rules, false);
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.report_id IS DISTINCT FROM p_report_id THEN RAISE EXCEPTION 'The hold belongs to another report'; END IF;
  IF h.delete_on IS NOT NULL AND h.state IN ('waiting', 'releasing') THEN
    RAISE EXCEPTION 'Its files are deleted on %. To decide again, undo it first', h.delete_on;
  END IF;
  IF h.state NOT IN ('held', 'releasing') THEN RAISE EXCEPTION 'This hold is %, not held', h.state; END IF;
  IF p_result IS NULL OR p_reason IS NULL THEN RAISE EXCEPTION 'A result and a reason are required'; END IF;
  IF p_reason IN ('authority_says_delete', 'authority_says_not_illegal') AND p_answer_date IS NULL THEN
    RAISE EXCEPTION 'answer_date is missing: the date of the authority''s written answer';
  END IF;
  IF p_reason = 'authority_says_delete' AND p_result <> 'delete' THEN RAISE EXCEPTION 'The authority says delete, so the result is delete'; END IF;
  IF p_answer_date > (now() AT TIME ZONE 'utc')::date + 1 THEN RAISE EXCEPTION 'The answer date is in the future'; END IF;
  IF p_reason = 'authority_says_not_illegal' AND p_breaks_rules IS NULL THEN
    RAISE EXCEPTION 'The founder must first say whether it breaks our rules (breaks_rules)';
  END IF;
  IF v_breaks AND p_result <> 'delete' THEN RAISE EXCEPTION 'It breaks our rules, so it does not go back: the result is delete'; END IF;

  IF p_file_ids IS NOT NULL THEN
    v_split := file_hold_split(h.id, p_admin_id, p_file_ids);
    SELECT * INTO h FROM file_holds x WHERE x.id = v_split;
  END IF;

  v_place := file_hold_original(h.id);
  -- The 30 days are for changing our mind. Its owner had already removed it:
  -- there is nothing to undo, so it is deleted today, below.
  IF v_breaks AND v_place = 'partly' THEN
    RAISE EXCEPTION 'Some of its files are still shown and some are not: ask again for each group by name (file_ids)';
  END IF;
  IF v_breaks AND v_place <> 'gone' THEN
    IF h.state <> 'held' THEN RAISE EXCEPTION 'A different release of this hold is under way'; END IF;
    PERFORM file_hold_take_down(h.id, p_admin_id);
    UPDATE file_holds
       SET state = 'waiting', release_result = 'delete', release_reason = p_reason, answer_date = p_answer_date, breaks_rules = true,
           delete_on = (now() AT TIME ZONE 'utc')::date + 30, case_number = nullif(btrim(p_case_number), ''), released_by = p_admin_id
     WHERE id = h.id;
    INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
    VALUES (p_admin_id, 'decide_file', 'file_hold', h.id, jsonb_build_object('report_id', h.report_id, 'reason', 'not illegal, breaks our rules', 'answer_date', p_answer_date));
    RETURN file_hold_get(h.id);
  END IF;

  IF p_result = 'return' AND v_place <> 'there' THEN
    RAISE EXCEPTION '%', CASE v_place
      WHEN 'gone' THEN 'Its owner removed it, or the account is gone, so nothing is published again. Ask the founder: if they say so, ask again with result delete'
      WHEN 'partly' THEN 'Some of its files are still shown and some are not: ask again for each group by name (file_ids)'
      ELSE 'Something no longer shows it and the database cannot tell who removed it: it stays held until the founder decides' END;
  END IF;
  -- Deleting without the authority saying so: when there is nowhere to return
  -- it, or, if nobody can tell, on the founder's word for this case. Asked by
  -- name, never a fallback of a refused return.
  IF p_result = 'delete' AND p_reason <> 'authority_says_delete' AND v_place <> 'gone' AND NOT (v_place = 'unclear' AND coalesce(p_founder_decided, false)) THEN
    RAISE EXCEPTION '%', CASE v_place
      WHEN 'there' THEN 'It still has a place to go back to: the result is return'
      WHEN 'partly' THEN 'Some of its files are still shown and some are not: ask again for each group by name (file_ids)'
      ELSE 'The database cannot tell that its owner removed it: ask the founder. If they say to delete it, add founder_decided' END;
  END IF;
  IF p_founder_decided AND NOT (v_place = 'unclear' AND p_result = 'delete' AND p_reason <> 'authority_says_delete') THEN
    RAISE EXCEPTION 'founder_decided is only for deleting what the database cannot explain. This one is: %', v_place;
  END IF;
  IF h.state = 'releasing' AND (h.release_result, h.release_reason) IS DISTINCT FROM (p_result, p_reason) THEN
    RAISE EXCEPTION 'A different release of this hold is under way';
  END IF;
  UPDATE file_holds
     SET state = 'releasing', release_result = p_result, release_reason = p_reason, answer_date = p_answer_date,
         breaks_rules = p_breaks_rules,
         original_gone = CASE WHEN p_result = 'delete' AND p_reason <> 'authority_says_delete' AND v_place = 'gone' THEN true END,
         founder_decided = CASE WHEN p_founder_decided THEN true END,
         case_number = nullif(btrim(p_case_number), ''), released_by = p_admin_id
   WHERE id = h.id;
  RETURN file_hold_get(h.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text, boolean, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text, boolean, uuid[]) TO service_role;

-- Same as before, plus: what we took down goes back with its files, and a
-- deletion whose day came is tried again the next night.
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
    IF v_state = 'returned' THEN PERFORM file_hold_put_back(h.id, h.released_by); END IF;
    DELETE FROM file_hold_taken t USING file_hold_files f WHERE f.id = t.file_id AND f.hold_id = h.id;
    -- Already gone from Cloudflare: the nightly job has nothing left to ask.
    IF v_state = 'deleted' THEN
      PERFORM video_cleanup_result(f.stream_uid, f.video_id, NULL) FROM file_hold_files f WHERE f.hold_id = h.id AND f.stream_uid IS NOT NULL AND f.video_id IS NOT NULL;
    END IF;
    INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
    VALUES (h.released_by, 'release_file', 'file_hold', h.id,
            jsonb_build_object('report_id', h.report_id, 'result', h.release_result, 'reason', h.release_reason, 'answer_date', h.answer_date, 'original_gone', h.original_gone,
                               'breaks_rules', h.breaks_rules, 'founder_decided', h.founder_decided));
    -- The report lives as long as the record: 12 months from the authority's
    -- answer, unless its own date is later. No date yet: it is set later anyway.
    IF h.release_reason <> 'wrong_file' THEN
      UPDATE user_reports r SET purge_after = greatest(r.purge_after, (h.answer_date::timestamp AT TIME ZONE 'utc') + interval '12 months')
       WHERE r.id = h.report_id AND r.purge_after IS NOT NULL;
    END IF;
  ELSIF v_kept = v_total AND h.delete_on IS NOT NULL THEN
    -- Its day came and nothing could be deleted: the next night tries again.
    v_state := 'waiting';
    UPDATE file_holds SET state = 'waiting' WHERE id = h.id;
  ELSIF v_kept = v_total THEN
    -- Nothing happened: held exactly as before the attempt.
    v_state := 'held';
    UPDATE file_holds
       SET state = 'held', release_result = NULL, release_reason = NULL, answer_date = NULL, breaks_rules = NULL, original_gone = NULL, founder_decided = NULL, case_number = NULL, released_by = NULL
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

-- Within the 30 days. It publishes nothing: the content stays down.
CREATE OR REPLACE FUNCTION public.file_hold_undo(p_hold_id uuid, p_admin_id uuid, p_report_id uuid)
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
  IF h.state <> 'waiting' THEN RAISE EXCEPTION 'This hold is %: there is nothing to undo', h.state; END IF;
  UPDATE file_holds
     SET state = 'held', release_result = NULL, release_reason = NULL, answer_date = NULL, breaks_rules = NULL, delete_on = NULL,
         case_number = NULL, released_by = NULL, last_reminded_at = now()
   WHERE id = h.id;
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (p_admin_id, 'undo_decide_file', 'file_hold', h.id, jsonb_build_object('report_id', h.report_id));
  RETURN file_hold_get(h.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_undo(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_undo(uuid, uuid, uuid) TO service_role;

-- For the nightly job: the holds whose day came, now being ended. One left
-- half done is given again.
CREATE OR REPLACE FUNCTION public.file_holds_due(p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  SELECT array_agg(x.id) INTO v_ids FROM (
    SELECT h.id FROM file_holds h WHERE h.state IN ('waiting', 'releasing') AND h.breaks_rules AND h.delete_on <= (now() AT TIME ZONE 'utc')::date
     ORDER BY h.delete_on LIMIT greatest(p_limit, 0) FOR UPDATE SKIP LOCKED) x;
  UPDATE file_holds SET state = 'releasing' WHERE id = ANY (v_ids);
  RETURN (SELECT coalesce(jsonb_agg(file_hold_get(i)), '[]'::jsonb) FROM unnest(v_ids) i);
END;
$$;
REVOKE ALL ON FUNCTION public.file_holds_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_holds_due(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- Who reads the state. A report with files waiting is still protected; the
-- authority already answered, so nobody is reminded and "Conviene mirar" does
-- not count it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_held_since(p_report_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT min(h.held_at) FROM file_holds h WHERE h.report_id = p_report_id AND h.state IN ('holding', 'held', 'releasing', 'waiting')
$$;
REVOKE ALL ON FUNCTION public.report_held_since(uuid) FROM PUBLIC, anon, authenticated;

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
     WHERE x.state IN ('holding', 'held', 'releasing') AND x.delete_on IS NULL AND coalesce(x.last_reminded_at, x.held_at) <= now() - interval '30 days'
       FOR UPDATE
  LOOP
    INSERT INTO admin_digest_queue (recipient, payload)
    VALUES (v_recipient, jsonb_build_object('kind', 'file_hold_reminder', 'report_id', h.report_id, 'held_since', h.held_at,
                                            -- Which reminder it is: 30, 60, 90. The same text twice would be folded away in the inbox.
                                            'days', floor(extract(epoch FROM now() - h.held_at) / 2592000)::int * 30));
    UPDATE file_holds SET last_reminded_at = now() WHERE id = h.id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_file_hold_reminders() FROM PUBLIC, anon, authenticated, service_role;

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
    INTO v FROM file_holds h WHERE h.state IN ('holding', 'held', 'releasing') AND h.delete_on IS NULL;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_file_holds() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_file_holds() TO authenticated;

-- "Restaurar" stays refused once the files were deleted: it would come back without them.
-- held: a case keeps its files. deleted: a case ended and they are gone.
CREATE OR REPLACE FUNCTION public.content_held_state(p_content_type text, p_content_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN bool_or(f.active) THEN 'held' WHEN bool_or(h.state = 'deleted') THEN 'deleted' END
    FROM file_hold_files f JOIN file_holds h ON h.id = f.hold_id
     WHERE (f.active OR h.state = 'deleted')
       AND CASE p_content_type
             WHEN 'post' THEN (h.subject = 'post' AND h.subject_id = p_content_id)
                           OR EXISTS (SELECT 1 FROM user_posts up WHERE up.id = p_content_id
                                       AND ((f.bucket_id = 'user-posts' AND f.object_path IN (SELECT user_post_media_paths(up.images)))
                                            OR up.images @> jsonb_build_array(jsonb_build_object('video_id', f.video_id::text))))
             WHEN 'video' THEN f.video_id = p_content_id
             WHEN 'opportunity' THEN (h.subject = 'opportunity_cover' AND h.subject_id = p_content_id)
             WHEN 'opportunity_listing' THEN (h.subject = 'opportunity_cover' AND h.subject_id = p_content_id)
             ELSE false END
$$;
REVOKE ALL ON FUNCTION public.content_held_state(text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.content_has_held_files(p_content_type text, p_content_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT content_held_state(p_content_type, p_content_id) IS NOT NULL $$;
REVOKE ALL ON FUNCTION public.content_has_held_files(text, uuid) FROM PUBLIC, anon, authenticated;

-- Same as before (20261228100000), plus the right words once the files are gone.
CREATE OR REPLACE FUNCTION public.admin_restore_content(p_takedown_id uuid, p_notify_publisher boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  t content_takedowns%ROWTYPE;
  v_was_open boolean;
  v_told boolean := false;
  v_title text;
  v_lang text;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO t FROM content_takedowns WHERE id = p_takedown_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Takedown not found');
  END IF;
  IF t.restored_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Already restored');
  END IF;
  IF t.created_at < timezone('utc', now()) - interval '30 days' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Restore is only possible for 30 days');
  END IF;
  -- It would come back without its photos.
  IF public.content_has_held_files(t.content_type, t.content_id) THEN
    RETURN jsonb_build_object('success', false, 'error', CASE content_held_state(t.content_type, t.content_id)
      WHEN 'deleted' THEN 'Its files were deleted. It cannot be restored.'
      ELSE 'Its files are held for an open case. It cannot be restored until the case ends.' END);
  END IF;

  CASE t.content_type
    WHEN 'post' THEN
      UPDATE user_posts SET deleted_at = NULL WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'comment' THEN
      UPDATE post_comments SET deleted_at = NULL WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'feed_item_comment' THEN
      UPDATE feed_item_comments SET deleted_at = NULL WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'profile_comment' THEN
      UPDATE profile_comments SET status = (t.prior->>'status')::public.comment_status
       WHERE id = t.content_id AND status = 'hidden';
    WHEN 'feed_item' THEN
      UPDATE home_feed_items SET deleted_at = NULL, metadata = metadata - 'taken_down'
       WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'video' THEN
      UPDATE home_feed_items SET deleted_at = NULL, metadata = metadata - 'taken_down'
       WHERE item_type = 'video_added' AND metadata->>'video_id' = t.content_id::text AND deleted_at = t.created_at;
      PERFORM set_config('hockia.restoring_content', 'on', true);
      UPDATE player_videos SET status = COALESCE(t.prior->>'status', 'ready'), updated_at = timezone('utc', now())
       WHERE id = t.content_id AND status = 'removed';
      PERFORM set_config('hockia.restoring_content', '', true);
    WHEN 'opportunity' THEN
      UPDATE opportunities SET cover_url = t.prior->>'cover_url'
       WHERE id = t.content_id AND cover_url IS NULL;
    WHEN 'opportunity_listing' THEN
      -- Back to its publisher: a draft if it was one, otherwise closed. Never
      -- reopened here (reopening announces the role again).
      PERFORM set_config('hockia.admin_listing_action', 'on', true);
      UPDATE opportunities
         SET taken_down_at = NULL,
             taken_down_by = NULL,
             status = CASE WHEN t.prior->>'status' = 'draft' THEN 'draft'::public.opportunity_status ELSE status END,
             closed_reason = CASE WHEN t.prior->>'status' = 'closed' THEN t.prior->>'closed_reason' ELSE closed_reason END
       WHERE id = t.content_id AND taken_down_at IS NOT NULL;
      PERFORM set_config('hockia.admin_listing_action', '', true);
  END CASE;

  UPDATE content_takedowns SET restored_at = timezone('utc', now()), restored_by = auth.uid() WHERE id = t.id;
  DELETE FROM profile_notifications
   WHERE kind IN ('content_removed', 'system_announcement') AND source_entity_id = t.id;

  -- A role that was open comes back closed. Unless they are told, its
  -- publisher has no way to know it is theirs to reopen.
  v_was_open := t.content_type = 'opportunity_listing' AND t.prior->>'status' = 'open';
  IF v_was_open AND p_notify_publisher AND t.author_id IS NOT NULL THEN
    BEGIN
      SELECT title INTO v_title FROM opportunities WHERE id = t.content_id;
      SELECT ui_language INTO v_lang FROM profiles WHERE id = t.author_id;
      PERFORM public.enqueue_notification(
        t.author_id, NULL, 'system_announcement'::public.profile_notification_kind, t.id,
        CASE WHEN COALESCE(v_lang, 'en') LIKE 'es%' THEN
          jsonb_build_object(
            'notice', 'listing_restored',
            'title', 'Tu oportunidad está disponible otra vez',
            'summary', format('%s se cerró por error. Puedes reabrirla desde Oportunidades.', COALESCE(v_title, 'Tu oportunidad')))
        ELSE
          jsonb_build_object(
            'notice', 'listing_restored',
            'title', 'Your opportunity is available again',
            'summary', format('%s was closed by mistake. You can reopen it from Opportunities.', COALESCE(v_title, 'Your opportunity')))
        END,
        NULL
      );
      v_told := true;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'restore notification failed: %', SQLERRM;
    END;
  END IF;

  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'restore_content', t.content_type, t.content_id, jsonb_build_object('takedown_id', t.id));

  RETURN jsonb_build_object('success', true, 'was_open', v_was_open, 'told_publisher', v_told);
END;
$function$;

-- Same as before (20261227100000), plus the day the files go.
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
    'held_since', public.report_held_since(r.id),
    -- Some files still wait for an answer; others already have a deletion date.
    'held_open', EXISTS (SELECT 1 FROM file_holds h WHERE h.report_id = r.id AND h.state IN ('holding', 'held', 'releasing') AND h.delete_on IS NULL),
    -- The profile shows another photo now, and nobody holds the reported one: the admin may ask to see it.
    'reported_photo', CASE WHEN r.content_type = 'user' AND public.report_held_since(r.id) IS NULL THEN (
      SELECT min(k.object_path) FROM reported_profile_photos k
       WHERE k.report_id = r.id AND NOT file_address_in_use('avatars', k.object_path)
         AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'avatars' AND o.name = k.object_path)
         AND NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.active AND f.bucket_id = 'avatars' AND f.object_path = k.object_path)) END,
    'files_deleted_on', (SELECT min(h.delete_on) FROM file_holds h WHERE h.report_id = r.id AND h.state IN ('waiting', 'releasing'))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_report_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_report_detail(uuid) TO authenticated;
