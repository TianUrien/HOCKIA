-- How a hold ends (founder approved in the legal session, 2026-12-25).
-- Extends 20261227100000. Steps: docs/engineering/operations.md, "Hold one file".
--
--   * Nowhere to return it: when its owner removed it, or the account is gone,
--     the file can be deleted instead of returned. Asked by name, case by case,
--     never as a fallback of a refused return. The record says why.
--   * Who removed it is written when it happens. If it is not clear that the
--     owner did, both endings are refused and the file stays held.
--   * The record of a hold, its audit lines and its report are kept 12 months
--     from the authority's written answer (a wrong file: from the decision, and
--     its report keeps its own date). Never deleted while a held copy exists.
--   * A takedown cannot be undone while the files are held.

ALTER TABLE public.file_holds ADD COLUMN IF NOT EXISTS original_gone boolean;
ALTER TABLE public.file_hold_files ADD COLUMN IF NOT EXISTS owner_removed_at timestamptz;

ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_release_rule;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_release_rule CHECK (
    release_reason IS NULL AND release_result IS NULL
    OR (release_reason = 'authority_says_delete' AND release_result = 'delete' AND answer_date IS NOT NULL)
    -- Not illegal can still break our rules: only the founder's "it does not" lets it back.
    OR (release_reason = 'authority_says_not_illegal' AND answer_date IS NOT NULL AND breaks_rules IS FALSE
        AND (release_result = 'return' OR original_gone IS TRUE))
    OR (release_reason = 'wrong_file' AND (release_result = 'return' OR original_gone IS TRUE)));

-- ---------------------------------------------------------------------------
-- Who removed it. A missing photo does not say who took it away, so it is
-- written at that moment: only when the signed-in member is its owner. An
-- admin, a job or the server leave no mark, and then nobody guesses.
-- ---------------------------------------------------------------------------

-- Is a held video still shown? A post's video lives as long as a post shows it.
CREATE OR REPLACE FUNCTION public.held_video_in_use(p_video_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM player_videos v
     WHERE v.id = p_video_id AND v.status <> 'removed'
       AND (v.kind <> 'post' OR EXISTS (
         SELECT 1 FROM user_posts up WHERE up.deleted_at IS NULL AND up.images @> jsonb_build_array(jsonb_build_object('video_id', v.id::text)))))
$$;
REVOKE ALL ON FUNCTION public.held_video_in_use(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.note_owner_removed_held_file()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o jsonb;
  v_bucket text;
  v_paths text[];
  v_videos uuid[];
BEGIN
  -- Almost always: nothing is held.
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.active) THEN RETURN NULL; END IF;
  o := to_jsonb(OLD);
  IF auth.uid()::text IS DISTINCT FROM (CASE TG_TABLE_NAME
       WHEN 'user_posts' THEN o->>'author_id' WHEN 'profiles' THEN o->>'id'
       WHEN 'club_media' THEN o->>'club_id' WHEN 'opportunities' THEN o->>'club_id' ELSE o->>'user_id' END) THEN
    RETURN NULL;
  END IF;
  CASE TG_TABLE_NAME
    WHEN 'user_posts' THEN
      IF o->>'deleted_at' IS NOT NULL THEN RETURN NULL; END IF;  -- already down: not the owner's doing
      v_bucket := 'user-posts';
      SELECT array_agg(p) INTO v_paths FROM user_post_media_paths(o->'images') p;
      SELECT array_agg((i->>'video_id')::uuid) INTO v_videos
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o->'images') = 'array' THEN o->'images' ELSE '[]'::jsonb END) i WHERE i->>'video_id' IS NOT NULL;
    WHEN 'profiles' THEN
      v_bucket := 'avatars';
      v_paths := ARRAY[extract_storage_path(o->>'avatar_url', 'avatars'), extract_storage_path(o->>'avatar_full_url', 'avatars'),
                       regexp_replace(extract_storage_path(o->>'avatar_url', 'avatars'), '/(crest|logo)_fit_([0-9]+\.[A-Za-z]+)$', '/\1_orig_\2')];
    WHEN 'gallery_photos' THEN v_bucket := 'gallery'; v_paths := ARRAY[extract_storage_path(o->>'photo_url', 'gallery')];
    WHEN 'club_media' THEN v_bucket := 'club-media'; v_paths := ARRAY[extract_storage_path(o->>'file_url', 'club-media')];
    WHEN 'opportunities' THEN v_bucket := 'role-covers'; v_paths := ARRAY[extract_storage_path(o->>'cover_url', 'role-covers')];
    WHEN 'player_videos' THEN v_videos := ARRAY[(o->>'id')::uuid];
    ELSE v_bucket := 'journey'; v_paths := ARRAY[extract_storage_path(o->>'image_url', 'journey')];
  END CASE;
  UPDATE file_hold_files f SET owner_removed_at = now()
   WHERE f.active AND f.owner_removed_at IS NULL
     AND ((f.bucket_id = v_bucket AND f.object_path = ANY (v_paths) AND NOT file_address_in_use(f.bucket_id, f.object_path))
          OR (f.video_id = ANY (v_videos) AND NOT held_video_in_use(f.video_id)));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- What the member does never fails because of this. Without the mark the
  -- file stays held and the founder is asked.
  RAISE WARNING 'note_owner_removed_held_file: %', SQLSTATE;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.note_owner_removed_held_file() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.user_posts;
CREATE TRIGGER trg_note_held_file_removed AFTER DELETE OR UPDATE OF deleted_at, images ON public.user_posts FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.profiles;
CREATE TRIGGER trg_note_held_file_removed AFTER UPDATE OF avatar_url, avatar_full_url ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.gallery_photos;
CREATE TRIGGER trg_note_held_file_removed AFTER DELETE OR UPDATE OF photo_url ON public.gallery_photos FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.club_media;
CREATE TRIGGER trg_note_held_file_removed AFTER DELETE OR UPDATE OF file_url ON public.club_media FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.career_history;
CREATE TRIGGER trg_note_held_file_removed AFTER DELETE OR UPDATE OF image_url ON public.career_history FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.umpire_appointments;
CREATE TRIGGER trg_note_held_file_removed AFTER DELETE OR UPDATE OF image_url ON public.umpire_appointments FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.opportunities;
CREATE TRIGGER trg_note_held_file_removed AFTER DELETE OR UPDATE OF cover_url ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.player_videos;
CREATE TRIGGER trg_note_held_file_removed AFTER DELETE ON public.player_videos FOR EACH ROW EXECUTE FUNCTION public.note_owner_removed_held_file();

-- The app deletes a video through video-delete, which acts as the server after
-- checking that the caller owns it. It says so here.
CREATE OR REPLACE FUNCTION public.note_owner_removed_held_video(p_video_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE file_hold_files f SET owner_removed_at = now()
   WHERE f.active AND f.owner_removed_at IS NULL AND f.video_id = p_video_id AND NOT held_video_in_use(p_video_id)
$$;
REVOKE ALL ON FUNCTION public.note_owner_removed_held_video(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.note_owner_removed_held_video(uuid) TO service_role;

-- there: every file still has a place that shows it. partly: some do.
-- gone: none does, and the account is gone or its owner removed each one.
-- unclear: none does, and nobody can say who removed it.
CREATE OR REPLACE FUNCTION public.file_hold_original(p_hold_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH f AS (
    SELECT x.owner_removed_at IS NOT NULL AS by_owner,
           CASE WHEN x.stream_uid IS NULL THEN file_address_in_use(x.bucket_id, x.object_path) ELSE held_video_in_use(x.video_id) END AS in_use
      FROM file_hold_files x WHERE x.hold_id = p_hold_id
  )
  SELECT CASE
    WHEN bool_and(in_use) THEN 'there'
    WHEN bool_or(in_use) THEN 'partly'
    WHEN bool_and(by_owner)
         OR EXISTS (SELECT 1 FROM file_holds h WHERE h.id = p_hold_id AND h.account_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = h.account_id)) THEN 'gone'
    ELSE 'unclear' END
  FROM f
$$;
REVOKE ALL ON FUNCTION public.file_hold_original(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.file_hold_can_return(p_hold_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.file_hold_original(p_hold_id) = 'there'
$$;
REVOKE ALL ON FUNCTION public.file_hold_can_return(uuid) FROM PUBLIC, anon, authenticated;

-- Same as before, plus: a clear answer when the date is missing, and deletion
-- when there is nowhere to return it.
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
  v_place text;
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.report_id IS DISTINCT FROM p_report_id THEN RAISE EXCEPTION 'The hold belongs to another report'; END IF;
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
  IF p_reason = 'authority_says_not_illegal' AND p_breaks_rules THEN
    RAISE EXCEPTION 'It breaks our rules, so it does not go back: it stays held, and the content is taken down as usual';
  END IF;
  v_place := file_hold_original(h.id);
  IF p_result = 'return' AND v_place <> 'there' THEN
    RAISE EXCEPTION '%', CASE v_place
      WHEN 'gone' THEN 'Its owner removed it, or the account is gone, so nothing is published again. Ask the founder: if they say so, ask again with result delete'
      ELSE 'Something no longer shows it and the database cannot tell who removed it: it stays held until the founder decides' END;
  END IF;
  -- Deleting without the authority saying so: only when there is nowhere to
  -- return it. Asked by name, never a fallback of a refused return.
  IF p_result = 'delete' AND p_reason <> 'authority_says_delete' AND v_place <> 'gone' THEN
    RAISE EXCEPTION '%', CASE v_place
      WHEN 'there' THEN 'It still has a place to go back to: the result is return'
      WHEN 'partly' THEN 'Some of its files are still shown somewhere and some are not: it stays held, ask the founder'
      ELSE 'The database cannot tell that its owner removed it: it stays held, ask the founder' END;
  END IF;
  IF h.state = 'releasing' AND (h.release_result, h.release_reason) IS DISTINCT FROM (p_result, p_reason) THEN
    RAISE EXCEPTION 'A different release of this hold is under way';
  END IF;
  UPDATE file_holds
     SET state = 'releasing', release_result = p_result, release_reason = p_reason, answer_date = p_answer_date,
         breaks_rules = p_breaks_rules,
         original_gone = CASE WHEN p_result = 'delete' AND p_reason <> 'authority_says_delete' THEN true END,
         case_number = nullif(btrim(p_case_number), ''), released_by = p_admin_id
   WHERE id = h.id;
  RETURN file_hold_get(h.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text) TO service_role;

-- Same as before, plus the report's own date.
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
            jsonb_build_object('report_id', h.report_id, 'result', h.release_result, 'reason', h.release_reason, 'answer_date', h.answer_date, 'original_gone', h.original_gone));
    -- The report lives as long as the record: 12 months from the authority's
    -- answer, unless its own date is later. No date yet: it is set later anyway.
    IF h.release_reason <> 'wrong_file' THEN
      UPDATE user_reports r SET purge_after = greatest(r.purge_after, (h.answer_date::timestamp AT TIME ZONE 'utc') + interval '12 months')
       WHERE r.id = h.report_id AND r.purge_after IS NOT NULL;
    END IF;
  ELSIF v_kept = v_total THEN
    -- Nothing happened: held exactly as before the attempt.
    v_state := 'held';
    UPDATE file_holds
       SET state = 'held', release_result = NULL, release_reason = NULL, answer_date = NULL, breaks_rules = NULL, original_gone = NULL, case_number = NULL, released_by = NULL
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

-- ---------------------------------------------------------------------------
-- The record of a hold goes 12 months after the authority's answer; a wrong
-- file, 12 months after the decision; an attempt that held nothing, 12 months
-- after it. With it, its lines in the audit log, or it would outlive itself.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_file_hold_records()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'utc')::date;
  v_ids uuid[];
BEGIN
  SELECT array_agg(h.id) INTO v_ids FROM file_holds h
   WHERE h.state IN ('returned', 'deleted', 'failed')
     AND (CASE WHEN h.state = 'failed' THEN (h.held_at AT TIME ZONE 'utc')::date
               WHEN h.release_reason = 'wrong_file' THEN (h.released_at AT TIME ZONE 'utc')::date
               ELSE h.answer_date END + interval '12 months')::date <= v_today
     AND NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.hold_id = h.id AND f.active)
     AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND split_part(o.name, '/', 1) = h.id::text);
  IF v_ids IS NULL THEN RETURN 0; END IF;
  DELETE FROM admin_audit_logs a WHERE a.target_type = 'file_hold' AND a.target_id = ANY (v_ids);
  DELETE FROM file_holds h WHERE h.id = ANY (v_ids);
  RETURN cardinality(v_ids);
END;
$$;
REVOKE ALL ON FUNCTION public.purge_file_hold_records() FROM PUBLIC, anon, authenticated, service_role;
DO $$ BEGIN PERFORM cron.schedule('purge_file_hold_records_daily', '23 3 * * *', 'SELECT public.purge_file_hold_records();'); END $$;

-- ---------------------------------------------------------------------------
-- "Restaurar" while files are held: refused. Same function otherwise
-- (20261223230000).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.content_has_held_files(p_content_type text, p_content_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM file_hold_files f JOIN file_holds h ON h.id = f.hold_id
     WHERE f.active
       AND CASE p_content_type
             WHEN 'post' THEN (h.subject = 'post' AND h.subject_id = p_content_id)
                           OR EXISTS (SELECT 1 FROM user_posts up WHERE up.id = p_content_id
                                       AND ((f.bucket_id = 'user-posts' AND f.object_path IN (SELECT user_post_media_paths(up.images)))
                                            OR up.images @> jsonb_build_array(jsonb_build_object('video_id', f.video_id::text))))
             WHEN 'video' THEN f.video_id = p_content_id
             WHEN 'opportunity' THEN (h.subject = 'opportunity_cover' AND h.subject_id = p_content_id)
             WHEN 'opportunity_listing' THEN (h.subject = 'opportunity_cover' AND h.subject_id = p_content_id)
             ELSE false END)
$$;
REVOKE ALL ON FUNCTION public.content_has_held_files(text, uuid) FROM PUBLIC, anon, authenticated;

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
  -- It would come back without its photos, and the case is not over.
  IF public.content_has_held_files(t.content_type, t.content_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Its files are held for an open case. It cannot be restored until the case ends.');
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

-- Same as before, plus which reminder it is.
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
