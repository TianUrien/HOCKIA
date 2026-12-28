-- Rollback of 20261228100000_hold_endings.sql. Refuses to run once a file was
-- deleted for having nowhere to go: the old rule cannot describe that record.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.file_holds WHERE original_gone) THEN RAISE EXCEPTION 'a hold ended with original_gone: keep this migration'; END IF;
END $$;
DO $$ BEGIN PERFORM cron.unschedule('purge_file_hold_records_daily'); EXCEPTION WHEN OTHERS THEN NULL; END $$;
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

DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.user_posts;
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.profiles;
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.gallery_photos;
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.club_media;
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.career_history;
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.umpire_appointments;
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.opportunities;
DROP TRIGGER IF EXISTS trg_note_held_file_removed ON public.player_videos;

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

DROP FUNCTION IF EXISTS public.note_owner_removed_held_file();
DROP FUNCTION IF EXISTS public.note_owner_removed_held_video(uuid);
DROP FUNCTION IF EXISTS public.purge_file_hold_records();
DROP FUNCTION IF EXISTS public.content_has_held_files(text, uuid);
DROP FUNCTION IF EXISTS public.file_hold_original(uuid);
DROP FUNCTION IF EXISTS public.held_video_in_use(uuid);
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_release_rule;
ALTER TABLE public.file_holds DROP COLUMN IF EXISTS original_gone;
ALTER TABLE public.file_hold_files DROP COLUMN IF EXISTS owner_removed_at;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_release_rule CHECK (
    release_reason IS NULL AND release_result IS NULL
    OR (release_reason = 'authority_says_delete' AND release_result = 'delete' AND answer_date IS NOT NULL)
    -- Not illegal can still break our rules: only the founder's "it does not" lets it back.
    OR (release_reason = 'authority_says_not_illegal' AND release_result = 'return' AND answer_date IS NOT NULL AND breaks_rules IS FALSE)
    OR (release_reason = 'wrong_file' AND release_result = 'return'));
