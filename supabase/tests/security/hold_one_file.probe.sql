-- Probe: holding one file (20261227100000). Run against staging after the
-- migration. Everything is rolled back; file moves are imitated by renaming
-- the rows of storage.objects, the way the Storage API leaves them.
--
-- Expected: every line of the final message ends in "ok".
BEGIN;
DO $t$
DECLARE
  o text := ''; v_admin uuid; v_target uuid; v_post uuid; v_report uuid; v_path text; h file_holds; h2 file_holds; v_vid uuid; v_n int; v_s text;
  fn text;
BEGIN
  -- 1. who can do what
  FOREACH fn IN ARRAY ARRAY['file_hold_candidates(uuid)', 'file_hold_start(uuid,uuid,text,text,uuid)', 'file_hold_finish(uuid)',
    'file_hold_release_start(uuid,uuid,uuid,text,text,date,text)', 'file_hold_release_finish(uuid,boolean)', 'run_file_hold(jsonb)',
    'queue_file_hold_reminders()', 'report_has_held_file(uuid)', 'assert_hold_admin(uuid)'] LOOP
    IF has_function_privilege('anon', 'public.' || fn, 'execute') OR has_function_privilege('authenticated', 'public.' || fn, 'execute') THEN
      RAISE EXCEPTION 'FAIL: % can be run by members', fn;
    END IF;
  END LOOP;
  o := o || E'\nfunctions closed to members ok';
  IF has_table_privilege('anon', 'file_holds', 'select') OR has_table_privilege('authenticated', 'file_holds', 'select')
     OR has_table_privilege('service_role', 'file_holds', 'delete') OR has_table_privilege('service_role', 'file_holds', 'update') THEN RAISE EXCEPTION 'FAIL: table grants'; END IF;
  IF (SELECT public FROM storage.buckets WHERE id = 'held-files') IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: bucket is public'; END IF;
  o := o || E'\ntable and bucket closed ok';

  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT up.id, up.author_id, x INTO v_post, v_target, v_path
    FROM user_posts up CROSS JOIN LATERAL user_post_media_paths(up.images) x
    JOIN storage.objects s ON s.bucket_id = 'user-posts' AND s.name = x
   WHERE up.deleted_at IS NULL AND up.author_id <> v_admin ORDER BY up.created_at DESC LIMIT 1;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category)
  VALUES (v_admin, v_target, 'post', v_post, 'probe', 'inappropriate_content') RETURNING id INTO v_report;

  -- 2. the files behind the report
  SELECT count(*) INTO v_n FROM file_hold_candidates(v_report) c WHERE c.object_path = v_path AND c.file_exists AND NOT c.held;
  IF v_n < 1 THEN RAISE EXCEPTION 'FAIL: candidates'; END IF;
  o := o || E'\ncandidates ok';

  -- 3. refusals
  BEGIN PERFORM file_hold_start(v_target, v_report, 'user-posts', v_path); RAISE EXCEPTION 'FAIL: not an admin'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM file_hold_start(v_admin, v_report, 'user-posts', 'nope'); RAISE EXCEPTION 'FAIL: missing file'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  o := o || E'\nnon-admin and missing file refused ok';

  -- 4. a move that did not happen
  h := file_hold_start(v_admin, v_report, 'user-posts', v_path);
  v_s := file_hold_finish(h.id);  -- on its own line: the next check must see what it wrote
  IF v_s <> 'failed' OR report_has_held_file(v_report) THEN RAISE EXCEPTION 'FAIL: failed move'; END IF;
  o := o || E'\nfailed move is not a hold ok';

  -- 5. hold on a report already closed: it opens again and cannot close
  UPDATE user_reports SET status = 'resolved' WHERE id = v_report;
  INSERT INTO storage_cleanup_queue (bucket_id, object_path, reason, queued_at) VALUES ('user-posts', v_path, 'probe', now() - interval '40 days')
    ON CONFLICT (bucket_id, object_path) WHERE processed_at IS NULL DO UPDATE SET queued_at = EXCLUDED.queued_at;
  UPDATE user_reports SET reviewed_at = now() - interval '40 days' WHERE id = v_report;
  UPDATE user_posts SET deleted_at = now() - interval '40 days' WHERE id = v_post;
  UPDATE storage_cleanup_queue SET queued_at = now() - interval '40 days' WHERE bucket_id = 'user-posts' AND object_path = v_path;
  IF NOT EXISTS (SELECT 1 FROM storage_cleanup_eligible(interval '7 days', 200, 5000) e WHERE e.object_path = v_path) THEN RAISE EXCEPTION 'FAIL: baseline, the clean-up should want this file'; END IF;
  h := file_hold_start(v_admin, v_report, 'user-posts', v_path);
  h2 := file_hold_start(v_admin, v_report, 'user-posts', v_path);
  IF h2.id <> h.id THEN RAISE EXCEPTION 'FAIL: held twice'; END IF;
  UPDATE storage.objects SET bucket_id = 'held-files', name = h.id::text WHERE bucket_id = 'user-posts' AND name = v_path;
  IF file_hold_finish(h.id) <> 'held' THEN RAISE EXCEPTION 'FAIL: hold'; END IF;
  SELECT status INTO v_s FROM user_reports WHERE id = v_report;
  IF v_s <> 'reviewed' THEN RAISE EXCEPTION 'FAIL: report is %', v_s; END IF;
  UPDATE user_reports SET status = 'dismissed' WHERE id = v_report RETURNING status INTO v_s;
  IF v_s <> 'reviewed' THEN RAISE EXCEPTION 'FAIL: report closed while held'; END IF;
  o := o || E'\nheld once, report stays open ok';

  -- 6. nothing deletes it
  IF EXISTS (SELECT 1 FROM storage_cleanup_eligible(interval '7 days', 200, 5000) e WHERE e.object_path = v_path) THEN RAISE EXCEPTION 'FAIL: clean-up wants a held file'; END IF;
  BEGIN PERFORM enqueue_storage_objects_for_prefix('held-files', left(h.id::text, 8)); RAISE EXCEPTION 'FAIL: queued from the private bucket'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  PERFORM enqueue_orphaned_storage_objects(5000, interval '0');
  IF EXISTS (SELECT 1 FROM storage_cleanup_queue q WHERE q.bucket_id = 'held-files') THEN RAISE EXCEPTION 'FAIL: sweep saw the private bucket'; END IF;
  UPDATE user_reports SET purge_after = now() - interval '1 day' WHERE id = v_report;
  PERFORM purge_expired_reports();
  IF NOT EXISTS (SELECT 1 FROM user_reports WHERE id = v_report) THEN RAISE EXCEPTION 'FAIL: report purged while held'; END IF;
  o := o || E'\nclean-up, sweep and purge leave it alone ok';

  -- 7. members see nothing
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_target, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM storage.objects WHERE bucket_id = 'held-files';
  RESET ROLE;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL: the owner sees the held file'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  IF (admin_get_report_detail(v_report)->>'held_file')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: the sheet does not know'; END IF;
  IF admin_get_report_detail(v_report)::text LIKE '%' || h.id || '%' THEN RAISE EXCEPTION 'FAIL: the sheet names the file'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  o := o || E'\nowner sees nothing, sheet says it ok';

  -- 8. reminder: not before 30 days, once, again 30 days later
  INSERT INTO app_settings (key, value) VALUES ('admin_digest_email', 'probe@example.com') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
  ALTER TABLE admin_digest_queue DISABLE TRIGGER USER;
  IF queue_file_hold_reminders() <> 0 THEN RAISE EXCEPTION 'FAIL: reminder too early'; END IF;
  UPDATE file_holds SET held_at = now() - interval '31 days' WHERE id = h.id;
  v_n := queue_file_hold_reminders();
  IF v_n <> 1 THEN RAISE EXCEPTION 'FAIL: reminder due, queued %', v_n; END IF;
  v_n := queue_file_hold_reminders();
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL: reminder twice'; END IF;
  UPDATE file_holds SET last_reminded_at = now() - interval '30 days' WHERE id = h.id;
  IF queue_file_hold_reminders() <> 1 THEN RAISE EXCEPTION 'FAIL: reminder again'; END IF;
  o := o || E'\nreminder every 30 days ok';

  -- 9. the only ways out
  FOREACH v_s IN ARRAY ARRAY['return|authority_says_delete|2026-12-20', 'delete|authority_says_not_illegal|2026-12-20', 'delete|wrong_file|2026-12-20',
                             'delete|authority_says_delete|', 'return|authority_says_not_illegal|', 'return|because|2026-12-20'] LOOP
    BEGIN
      PERFORM file_hold_release_start(h.id, v_admin, v_report, split_part(v_s, '|', 1), split_part(v_s, '|', 2), nullif(split_part(v_s, '|', 3), '')::date);
      RAISE EXCEPTION 'FAIL: accepted %', v_s;
    EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  BEGIN PERFORM file_hold_release_start(h.id, v_admin, gen_random_uuid(), 'return', 'wrong_file'); RAISE EXCEPTION 'FAIL: other report'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  o := o || E'\nseven wrong releases refused ok';

  -- 10. a release that did not happen, then one that did
  PERFORM file_hold_release_start(h.id, v_admin, v_report, 'return', 'wrong_file');
  IF file_hold_release_finish(h.id) <> 'held' THEN RAISE EXCEPTION 'FAIL: release without a move'; END IF;
  PERFORM file_hold_release_start(h.id, v_admin, v_report, 'return', 'wrong_file');
  UPDATE storage.objects SET bucket_id = 'user-posts', name = v_path WHERE bucket_id = 'held-files' AND name = h.id::text;
  IF file_hold_release_finish(h.id) <> 'returned' THEN RAISE EXCEPTION 'FAIL: return'; END IF;
  SELECT status INTO v_s FROM user_reports WHERE id = v_report;
  IF v_s <> 'resolved' THEN RAISE EXCEPTION 'FAIL: report after the return is %', v_s; END IF;
  o := o || E'\nreturn, report closes ok';

  -- 11. video: held with no move, the row's own deletion does not end the hold
  SELECT v.id INTO v_vid FROM player_videos v WHERE v.cf_uid IS NOT NULL LIMIT 1;
  IF v_vid IS NULL THEN o := o || E'\nvideo: none on this database, not tried'; ELSE
    h := file_hold_start(v_admin, v_report, NULL, NULL, v_vid);
    DELETE FROM player_videos WHERE id = v_vid;
    IF h.state <> 'held' OR NOT EXISTS (SELECT 1 FROM file_holds WHERE id = h.id AND stream_uid IS NOT NULL AND released_at IS NULL) THEN RAISE EXCEPTION 'FAIL: video hold'; END IF;
    PERFORM file_hold_release_start(h.id, v_admin, v_report, 'delete', 'authority_says_delete', '2026-12-20', 'EXP-1/2026');
    IF file_hold_release_finish(h.id, false) <> 'held' THEN RAISE EXCEPTION 'FAIL: video not deleted by Cloudflare'; END IF;
    PERFORM file_hold_release_start(h.id, v_admin, v_report, 'delete', 'authority_says_delete', '2026-12-20', 'EXP-1/2026');
    IF file_hold_release_finish(h.id, true) <> 'deleted' THEN RAISE EXCEPTION 'FAIL: video deleted'; END IF;
    o := o || E'\nvideo ok';
  END IF;
  SELECT count(*) INTO v_n FROM admin_audit_logs WHERE action IN ('hold_file', 'release_file') AND metadata::text LIKE '%' || v_path || '%';
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL: an address in the log'; END IF;
  o := o || E'\nlog has ids only ok';
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
