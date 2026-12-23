-- Probe for 20261220120000_profile_comment_delete_clears_notice.sql
-- Run on staging only, after the migration is applied. Rolls itself back.
-- The ids are the E2E player (recipient) and the E2E club (author) on staging.
--
-- PASS: before live=t text=t | after live=f text=f | other live notices N -> N
DO $t$
DECLARE
  v_recipient constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_author constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_id uuid; v_before record; v_after record; v_other int; v_other2 int;
BEGIN
  DELETE FROM public.profile_comments WHERE profile_id = v_recipient AND author_profile_id = v_author;
  SELECT count(*) INTO v_other FROM public.profile_notifications WHERE cleared_at IS NULL;
  INSERT INTO public.profile_comments (profile_id, author_profile_id, content, status)
  VALUES (v_recipient, v_author, '[QA] probe comment that will be deleted', 'visible') RETURNING id INTO v_id;
  SELECT cleared_at IS NULL AS live, metadata ? 'snippet' AS has_text INTO v_before
    FROM public.profile_notifications WHERE kind = 'profile_comment_created' AND source_entity_id = v_id;
  DELETE FROM public.profile_comments WHERE id = v_id;
  SELECT cleared_at IS NULL AS live, metadata ? 'snippet' AS has_text INTO v_after
    FROM public.profile_notifications WHERE kind = 'profile_comment_created' AND source_entity_id = v_id;
  SELECT count(*) INTO v_other2 FROM public.profile_notifications WHERE cleared_at IS NULL;
  RAISE EXCEPTION 'PROBE (rolled back) before live=% text=% | after live=% text=% | other live notices % -> %',
    v_before.live, v_before.has_text, v_after.live, v_after.has_text, v_other, v_other2;
END $t$;
