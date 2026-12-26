-- Rollback of 20261230100000_content_removed_email.sql. Refuses while someone
-- still has to be told: end or undo those cases first.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.file_hold_notices n JOIN public.file_holds h ON h.id = n.hold_id WHERE h.state = 'waiting') THEN
    RAISE EXCEPTION 'A case is waiting with a notice: end it or undo it first';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text, boolean, uuid[], jsonb);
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
DROP FUNCTION IF EXISTS public.file_hold_notices_waiting(integer);
DROP FUNCTION IF EXISTS public.file_hold_notice_words(uuid);
DROP FUNCTION IF EXISTS public.file_hold_notice_in_app(uuid, text, text);
DROP FUNCTION IF EXISTS public.file_hold_notice_bounced(text, boolean, timestamptz);
DROP FUNCTION IF EXISTS public.file_hold_notice_finish(uuid, boolean, text, timestamptz, text);
DROP FUNCTION IF EXISTS public.file_hold_notice_refused(uuid, date);
DROP FUNCTION IF EXISTS public.file_hold_notice_claim(uuid);
DROP FUNCTION IF EXISTS public.file_hold_notice_now(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.file_hold_notice_start(uuid, jsonb);
DROP FUNCTION IF EXISTS public.file_hold_author_minor(uuid);
DROP TABLE IF EXISTS public.file_hold_notices;
ALTER TABLE public.file_holds DROP COLUMN IF EXISTS authority_told_on;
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
