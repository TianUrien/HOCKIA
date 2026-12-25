-- Rollback of 20261229100000_hold_breaks_rules.sql. Refuses to run once a hold
-- used one of its endings: the old rule cannot describe that record. Functions
-- first: file-hold and storage-cleanup call what this drops.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.file_holds WHERE delete_on IS NOT NULL OR founder_decided) OR EXISTS (SELECT 1 FROM public.file_hold_files WHERE folder IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.file_hold_taken) THEN RAISE EXCEPTION 'a hold uses this migration: keep it'; END IF;
END $$;
DROP FUNCTION IF EXISTS public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text, boolean, uuid[]);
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

CREATE OR REPLACE FUNCTION public.report_held_since(p_report_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT min(h.held_at) FROM file_holds h WHERE h.report_id = p_report_id AND h.state IN ('holding', 'held', 'releasing')
$$;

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
DROP FUNCTION IF EXISTS public.content_held_state(text, uuid);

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

REVOKE ALL ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text) TO service_role;
DROP TRIGGER IF EXISTS trg_file_hold_known_owner_removal ON public.file_hold_files;
DROP TRIGGER IF EXISTS trg_note_reported_photo_changed ON public.profiles;
DROP FUNCTION IF EXISTS public.file_hold_known_owner_removal();
DROP FUNCTION IF EXISTS public.note_owner_changed_reported_photo();
ALTER TABLE public.reported_profile_photos DROP COLUMN IF EXISTS changed_by_owner_at;
DROP FUNCTION IF EXISTS public.file_holds_due(integer);
DROP FUNCTION IF EXISTS public.file_hold_undo(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.file_hold_split(uuid, uuid, uuid[]);
DROP FUNCTION IF EXISTS public.file_hold_put_back(uuid, uuid);
DROP FUNCTION IF EXISTS public.file_hold_take_down(uuid, uuid);
DROP FUNCTION IF EXISTS public.file_hold_file_place(uuid);
DROP TABLE IF EXISTS public.file_hold_taken;
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_waiting;
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_release_rule;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_release_rule CHECK (
    release_reason IS NULL AND release_result IS NULL
    OR (release_reason = 'authority_says_delete' AND release_result = 'delete' AND answer_date IS NOT NULL)
    -- Not illegal can still break our rules: only the founder's "it does not" lets it back.
    OR (release_reason = 'authority_says_not_illegal' AND answer_date IS NOT NULL AND breaks_rules IS FALSE
        AND (release_result = 'return' OR original_gone IS TRUE))
    OR (release_reason = 'wrong_file' AND (release_result = 'return' OR original_gone IS TRUE)));
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_state_check;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_state_check CHECK (state IN ('holding', 'held', 'releasing', 'returned', 'deleted', 'failed'));
ALTER TABLE public.file_holds DROP COLUMN IF EXISTS delete_on;
ALTER TABLE public.file_holds DROP COLUMN IF EXISTS founder_decided;
ALTER TABLE public.file_hold_files DROP COLUMN IF EXISTS folder;
