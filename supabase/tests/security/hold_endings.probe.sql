-- Probe: how a hold ends (20261228100000). Run against staging after the
-- migration. Everything is rolled back; file moves are imitated by renaming
-- the rows of storage.objects.
--
-- Expected: every line of the final message ends in "ok".
BEGIN;
CREATE FUNCTION pg_temp.keep(p_hold uuid) RETURNS void LANGUAGE sql AS $$
  UPDATE storage.objects s SET bucket_id = 'held-files', name = p_hold || '/' || f.id FROM public.file_hold_files f
   WHERE f.hold_id = p_hold AND s.bucket_id = f.bucket_id AND s.name = f.object_path $$;
-- 'ok' or the words of the refusal
CREATE FUNCTION pg_temp.ask(p_hold uuid, p_admin uuid, p_report uuid, p_result text, p_reason text, p_date date DEFAULT NULL, p_rules boolean DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
BEGIN PERFORM public.file_hold_release_start(p_hold, p_admin, p_report, p_result, p_reason, p_date, p_rules); RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
DO $t$
DECLARE
  o text := ''; v_admin uuid; v_owner uuid; v_post uuid; v_report uuid; v_hold uuid; v_hold2 uuid; v_takedown uuid; v_photos uuid[]; j jsonb; v_s text; v_n int; fn text; v_day date := (now() AT TIME ZONE 'utc')::date;
  v_url constant text := 'https://x.supabase.co/storage/v1/object/public/';
BEGIN
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('file_hold_original', 'held_video_in_use', 'note_owner_removed_held_file', 'note_owner_removed_held_video', 'purge_file_hold_records', 'content_has_held_files', 'file_hold_release_start', 'file_hold_release_finish') LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: % can be run by members', fn; END IF;
  END LOOP;
  o := o || E'\nfunctions closed ok';

  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT p.id INTO v_owner FROM profiles p WHERE p.role = 'player' AND p.id <> v_admin AND NOT EXISTS (SELECT 1 FROM gallery_photos g WHERE g.user_id = p.id) LIMIT 1;

  -- 1. the owner deletes the post, from the app
  INSERT INTO storage.objects (bucket_id, name) VALUES ('user-posts', v_owner || '/probe1.jpg');
  INSERT INTO user_posts (author_id, content, images) VALUES (v_owner, 'probe', jsonb_build_array(jsonb_build_object('url', v_url || 'user-posts/' || v_owner || '/probe1.jpg', 'order', 0))) RETURNING id INTO v_post;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_owner, 'post', v_post, 'probe', 'inappropriate_content') RETURNING id INTO v_report;
  v_hold := (file_hold_start(v_admin, v_report)->>'id')::uuid;
  PERFORM pg_temp.keep(v_hold); PERFORM file_hold_finish(v_hold);
  IF file_hold_original(v_hold) <> 'there' THEN RAISE EXCEPTION 'FAIL: the post is there, says %', file_hold_original(v_hold); END IF;
  v_s := pg_temp.ask(v_hold, v_admin, v_report, 'delete', 'wrong_file');
  IF v_s NOT LIKE 'It still has a place%' THEN RAISE EXCEPTION 'FAIL: deleted with the post up: %', v_s; END IF;
  v_s := pg_temp.ask(v_hold, v_admin, v_report, 'return', 'authority_says_not_illegal', NULL, false);
  IF v_s NOT LIKE 'answer_date is missing%' THEN RAISE EXCEPTION 'FAIL: no date: %', v_s; END IF;

  -- 2. a takedown is not undone while held
  IF NOT content_has_held_files('post', v_post) THEN RAISE EXCEPTION 'FAIL: the post does not know its files are held'; END IF;
  IF content_has_held_files('post', gen_random_uuid()) THEN RAISE EXCEPTION 'FAIL: another post says held'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  j := admin_takedown_content('post', v_post, v_report, 'probe');
  SELECT t.id INTO v_takedown FROM content_takedowns t WHERE t.content_id = v_post ORDER BY t.created_at DESC LIMIT 1;
  IF v_takedown IS NULL THEN RAISE EXCEPTION 'FAIL: takedown, %', j; END IF;
  j := admin_restore_content(v_takedown);
  IF (j->>'success')::boolean IS NOT FALSE OR j->>'error' NOT LIKE 'Its files are held%' THEN RAISE EXCEPTION 'FAIL: restored while held, %', j; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  -- taken down by us: not the owner's doing, so nobody guesses
  IF file_hold_original(v_hold) <> 'unclear' THEN RAISE EXCEPTION 'FAIL: our takedown says %', file_hold_original(v_hold); END IF;
  FOREACH v_s IN ARRAY ARRAY['return', 'delete'] LOOP
    IF pg_temp.ask(v_hold, v_admin, v_report, v_s, 'authority_says_not_illegal', v_day, false) = 'ok' THEN RAISE EXCEPTION 'FAIL: % after our takedown', v_s; END IF;
  END LOOP;
  o := o || E'\nour own takedown: no return, no deletion, no undo ok';
  UPDATE user_posts SET deleted_at = NULL WHERE id = v_post;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  j := delete_user_post(v_post);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  IF (j->>'success')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: the owner could not delete, %', j; END IF;
  IF file_hold_original(v_hold) <> 'gone' THEN RAISE EXCEPTION 'FAIL: the owner deleted it, says %', file_hold_original(v_hold); END IF;
  v_s := pg_temp.ask(v_hold, v_admin, v_report, 'return', 'authority_says_not_illegal', v_day, false);
  IF v_s NOT LIKE '%ask again with result delete' THEN RAISE EXCEPTION 'FAIL: return of a deleted post: %', v_s; END IF;
  IF pg_temp.ask(v_hold, v_admin, v_report, 'delete', 'authority_says_not_illegal', v_day, true) = 'ok' THEN RAISE EXCEPTION 'FAIL: breaks our rules, deleted at once'; END IF;
  UPDATE user_reports SET purge_after = now() + interval '1 day' WHERE id = v_report;
  v_s := pg_temp.ask(v_hold, v_admin, v_report, 'delete', 'authority_says_not_illegal', v_day - 3, false);
  IF v_s <> 'ok' THEN RAISE EXCEPTION 'FAIL: nowhere to return it: %', v_s; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'held-files' AND name LIKE v_hold || '/%';
  j := file_hold_release_finish(v_hold);
  IF j->>'state' <> 'deleted' OR (SELECT original_gone FROM file_holds WHERE id = v_hold) IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: deleted, %', j; END IF;
  IF (SELECT (purge_after AT TIME ZONE 'utc')::date FROM user_reports WHERE id = v_report) <> (v_day - 3 + interval '12 months')::date THEN RAISE EXCEPTION 'FAIL: the report goes before the record'; END IF;
  o := o || E'\nowner deleted it: return refused, deletion asked by name, report as long as the record ok';

  -- 3. three gallery photos held together: some gone, all gone by us, all gone by the owner
  INSERT INTO storage.objects (bucket_id, name) SELECT 'gallery', v_owner || '/probe' || n || '.jpg' FROM generate_series(1, 2) n;
  WITH i AS (INSERT INTO gallery_photos (user_id, photo_url, order_index) SELECT v_owner, v_url || 'gallery/' || v_owner || '/probe' || n || '.jpg', n FROM generate_series(1, 2) n RETURNING id) SELECT array_agg(id) INTO v_photos FROM i;
  v_hold := (file_hold_start(v_admin, NULL, NULL, NULL, jsonb_build_array(jsonb_build_object('bucket', 'gallery', 'path', v_owner || '/probe1.jpg'), jsonb_build_object('bucket', 'gallery', 'path', v_owner || '/probe2.jpg')))->>'id')::uuid;
  PERFORM pg_temp.keep(v_hold); PERFORM file_hold_finish(v_hold);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  DELETE FROM gallery_photos WHERE id = v_photos[1];
  RESET ROLE;
  IF file_hold_original(v_hold) <> 'partly' OR pg_temp.ask(v_hold, v_admin, NULL, 'delete', 'wrong_file') = 'ok' OR pg_temp.ask(v_hold, v_admin, NULL, 'return', 'wrong_file') = 'ok' THEN RAISE EXCEPTION 'FAIL: one of two, %', file_hold_original(v_hold); END IF;
  -- someone else, not the owner
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  DELETE FROM gallery_photos WHERE id = v_photos[2];
  PERFORM set_config('request.jwt.claims', '', true);
  IF file_hold_original(v_hold) <> 'unclear' OR pg_temp.ask(v_hold, v_admin, NULL, 'delete', 'wrong_file') = 'ok' THEN RAISE EXCEPTION 'FAIL: removed by another, %', file_hold_original(v_hold); END IF;
  UPDATE file_hold_files SET owner_removed_at = now() WHERE hold_id = v_hold;
  v_s := pg_temp.ask(v_hold, v_admin, NULL, 'delete', 'wrong_file');
  IF v_s <> 'ok' THEN RAISE EXCEPTION 'FAIL: wrong file, owner removed both: %', v_s; END IF;
  v_hold2 := v_hold;
  o := o || E'\nmixed and unclear stay held ok';

  -- 4. the record: never while a copy exists, never early, then with its log lines
  IF (SELECT count(*) FROM admin_audit_logs WHERE target_type = 'file_hold' AND target_id = v_hold2) = 0 THEN RAISE EXCEPTION 'FAIL: no log line to try with'; END IF;
  UPDATE file_holds SET held_at = now() - interval '3 years' WHERE id = v_hold2;
  PERFORM purge_file_hold_records();
  IF NOT EXISTS (SELECT 1 FROM file_holds WHERE id = v_hold2) THEN RAISE EXCEPTION 'FAIL: purged while releasing'; END IF;
  UPDATE file_holds SET state = 'deleted', released_at = now() - interval '13 months' WHERE id = v_hold2;
  PERFORM purge_file_hold_records();
  IF NOT EXISTS (SELECT 1 FROM file_holds WHERE id = v_hold2) THEN RAISE EXCEPTION 'FAIL: purged with an active file'; END IF;
  UPDATE file_hold_files SET active = false WHERE hold_id = v_hold2;
  PERFORM purge_file_hold_records();
  IF NOT EXISTS (SELECT 1 FROM file_holds WHERE id = v_hold2) THEN RAISE EXCEPTION 'FAIL: purged with a stored copy'; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'held-files' AND name LIKE v_hold2 || '/%';
  UPDATE file_holds SET released_at = now() - interval '11 months', answer_date = v_day - 900 WHERE id = v_hold2;
  PERFORM purge_file_hold_records();
  IF NOT EXISTS (SELECT 1 FROM file_holds WHERE id = v_hold2) THEN RAISE EXCEPTION 'FAIL: a wrong file counts from the decision'; END IF;
  UPDATE file_holds SET released_at = now() - interval '12 months 1 day' WHERE id = v_hold2;
  v_n := purge_file_hold_records();
  IF v_n < 1 OR EXISTS (SELECT 1 FROM file_holds WHERE id = v_hold2) OR EXISTS (SELECT 1 FROM file_hold_files WHERE hold_id = v_hold2) OR EXISTS (SELECT 1 FROM admin_audit_logs WHERE target_type = 'file_hold' AND target_id = v_hold2) THEN RAISE EXCEPTION 'FAIL: something of the record stayed'; END IF;
  o := o || E'\nrecord goes at 12 months with its log lines, never while a copy exists ok';

  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
