-- Probe: holding one file (20261227100000). Run against staging after the
-- migration. Everything is rolled back; file moves are imitated by renaming
-- the rows of storage.objects, the way the Storage API leaves them.
--
-- Expected: every line of the final message ends in "ok".
BEGIN;
DO $t$
DECLARE
  o text := ''; v_admin uuid; v_target uuid; v_post uuid; v_report uuid; v_path text; v_hold uuid; j jsonb; v_vid uuid; v_n int; v_s text; v_files int;
  v_paths text[]; v_avatar text; v_photo uuid; v_report2 uuid; fn text;
BEGIN
  -- 1. who can do what
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE 'file\_hold%' OR p.proname IN ('file_address_in_use', 'run_file_hold', 'report_held_since', 'assert_hold_admin', 'queue_file_hold_reminders')) LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: % can be run by members', fn; END IF;
  END LOOP;
  IF has_function_privilege('anon', 'admin_get_file_holds()', 'execute') THEN RAISE EXCEPTION 'FAIL: visitors read the count'; END IF;
  FOREACH v_s IN ARRAY ARRAY['file_holds', 'file_hold_files'] LOOP
    IF has_table_privilege('anon', v_s, 'select') OR has_table_privilege('authenticated', v_s, 'select')
       OR has_table_privilege('service_role', v_s, 'delete') OR has_table_privilege('service_role', v_s, 'update') THEN RAISE EXCEPTION 'FAIL: grants on %', v_s; END IF;
  END LOOP;
  IF (SELECT public FROM storage.buckets WHERE id = 'held-files') IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: bucket is public'; END IF;
  o := o || E'\nfunctions, tables and bucket closed ok';

  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT up.id, up.author_id INTO v_post, v_target
    FROM user_posts up
   WHERE up.deleted_at IS NULL AND up.author_id <> v_admin
     AND (SELECT count(*) FROM file_hold_targets('post', up.id) t WHERE t.bucket_id IS NOT NULL) >= 2
     AND NOT EXISTS (SELECT 1 FROM file_hold_targets('post', up.id) t WHERE t.stream_uid IS NOT NULL)
   ORDER BY up.created_at DESC LIMIT 1;
  IF v_post IS NULL THEN RAISE EXCEPTION 'FAIL: no post with two stored files to try with'; END IF;
  SELECT array_agg(t.object_path ORDER BY t.what), count(*) INTO v_paths, v_files FROM file_hold_targets('post', v_post) t;
  v_path := v_paths[1];
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category)
  VALUES (v_admin, v_target, 'post', v_post, 'probe', 'inappropriate_content') RETURNING id INTO v_report;
  o := o || E'\nthe report finds its ' || v_files || ' files by itself ok';

  -- 2. refusals
  FOREACH v_s IN ARRAY ARRAY['not an admin', 'nothing said', 'missing file', 'unknown report', 'unknown subject'] LOOP
    BEGIN
      CASE v_s WHEN 'not an admin' THEN PERFORM file_hold_start(v_target, v_report);
        WHEN 'nothing said' THEN PERFORM file_hold_start(v_admin);
        WHEN 'missing file' THEN PERFORM file_hold_start(v_admin, v_report, NULL, NULL, jsonb_build_array(jsonb_build_object('bucket', 'user-posts', 'path', v_path), jsonb_build_object('bucket', 'user-posts', 'path', 'nope')));
        WHEN 'unknown report' THEN PERFORM file_hold_start(v_admin, gen_random_uuid());
        ELSE PERFORM file_hold_start(v_admin, NULL, 'message', v_post); END CASE;
      RAISE EXCEPTION 'FAIL: accepted, %', v_s;
    EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  IF EXISTS (SELECT 1 FROM file_holds) THEN RAISE EXCEPTION 'FAIL: a refusal left a record'; END IF;
  o := o || E'\nfive wrong requests refused ok';

  -- 3. nothing moved, then only one file moved
  j := file_hold_start(v_admin, v_report); v_hold := (j->>'id')::uuid;
  IF jsonb_array_length(j->'files') <> v_files THEN RAISE EXCEPTION 'FAIL: files in the hold'; END IF;
  j := file_hold_finish(v_hold);
  IF j->>'state' <> 'failed' OR report_held_since(v_report) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: nothing moved, says %', j; END IF;
  j := file_hold_start(v_admin, v_report); v_hold := (j->>'id')::uuid;
  UPDATE storage.objects SET bucket_id = 'held-files', name = v_hold || '/' || (j->'files'->0->>'id') WHERE bucket_id = 'user-posts' AND name = j->'files'->0->>'object_path';
  j := file_hold_finish(v_hold);
  IF j->>'state' <> 'holding' OR jsonb_array_length(j->'left') <> v_files - 1 THEN RAISE EXCEPTION 'FAIL: half moved, says %', j; END IF;
  IF report_held_since(v_report) IS NULL THEN RAISE EXCEPTION 'FAIL: half moved is not protected'; END IF;
  o := o || E'\nnothing moved is no hold, half moved is not "held" and is protected ok';

  -- 4. held: once, and the report keeps its own state
  UPDATE user_reports SET status = 'resolved', reviewed_at = now() - interval '40 days' WHERE id = v_report;
  UPDATE user_posts SET deleted_at = now() - interval '40 days' WHERE id = v_post;
  INSERT INTO storage_cleanup_queue (bucket_id, object_path, reason, queued_at) SELECT 'user-posts', x, 'probe', now() - interval '40 days' FROM unnest(v_paths) x
    ON CONFLICT (bucket_id, object_path) WHERE processed_at IS NULL DO UPDATE SET queued_at = EXCLUDED.queued_at;
  UPDATE storage_cleanup_queue SET queued_at = now() - interval '40 days' WHERE bucket_id = 'user-posts' AND object_path = ANY (v_paths);
  j := file_hold_start(v_admin, v_report);
  IF (j->>'id')::uuid <> v_hold OR (SELECT count(*) FROM jsonb_array_elements(j->'files') f WHERE (f->>'kept')::boolean) <> 1 THEN RAISE EXCEPTION 'FAIL: asked again'; END IF;
  UPDATE storage.objects s SET bucket_id = 'held-files', name = v_hold || '/' || f.id FROM file_hold_files f WHERE f.hold_id = v_hold AND s.bucket_id = f.bucket_id AND s.name = f.object_path;
  j := file_hold_finish(v_hold);
  IF j->>'state' <> 'held' OR j->'still_public' <> '[]'::jsonb THEN RAISE EXCEPTION 'FAIL: hold, %', j; END IF;
  j := file_hold_start(v_admin, NULL, 'post', v_post);
  IF (j->>'id')::uuid <> v_hold THEN RAISE EXCEPTION 'FAIL: held twice'; END IF;
  SELECT status INTO v_s FROM user_reports WHERE id = v_report;
  IF v_s <> 'resolved' THEN RAISE EXCEPTION 'FAIL: the report was touched, %', v_s; END IF;
  o := o || E'\nheld once, the report keeps its own state ok';

  -- 5. nothing deletes it
  IF EXISTS (SELECT 1 FROM storage_cleanup_eligible(interval '7 days', 200, 5000) e WHERE e.object_path = ANY (v_paths)) THEN RAISE EXCEPTION 'FAIL: clean-up wants a held file'; END IF;
  UPDATE file_hold_files SET active = false WHERE hold_id = v_hold;  -- baseline: the hold is what stops it
  SELECT count(*) INTO v_n FROM storage_cleanup_eligible(interval '7 days', 200, 5000) e WHERE e.object_path = ANY (v_paths);
  IF v_n = 0 THEN RAISE EXCEPTION 'FAIL: without the hold the clean-up should want them'; END IF;
  UPDATE file_hold_files SET active = true WHERE hold_id = v_hold;
  BEGIN PERFORM enqueue_storage_objects_for_prefix('held-files', left(v_hold::text, 8)); RAISE EXCEPTION 'FAIL: queued from the private bucket'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  PERFORM enqueue_orphaned_storage_objects(5000, interval '0');
  IF EXISTS (SELECT 1 FROM storage_cleanup_queue q WHERE q.bucket_id = 'held-files') THEN RAISE EXCEPTION 'FAIL: sweep saw the private bucket'; END IF;
  UPDATE user_reports SET purge_after = now() - interval '1 day' WHERE id = v_report;
  PERFORM purge_expired_reports();
  IF NOT EXISTS (SELECT 1 FROM user_reports WHERE id = v_report) THEN RAISE EXCEPTION 'FAIL: report purged while held'; END IF;
  o := o || E'\nclean-up, sweep and purge leave it alone ok';

  -- 6. who sees it
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_target, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM storage.objects WHERE bucket_id = 'held-files';
  BEGIN PERFORM admin_get_file_holds(); v_n := 99; EXCEPTION WHEN OTHERS THEN NULL; END;
  RESET ROLE;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL: the owner sees something (%)', v_n; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  j := admin_get_report_detail(v_report);
  IF j->>'held_since' IS NULL THEN RAISE EXCEPTION 'FAIL: the sheet does not know'; END IF;
  IF j::text LIKE '%' || v_hold || '%' THEN RAISE EXCEPTION 'FAIL: the sheet names the hold'; END IF;
  o := o || E'\nowner sees nothing, sheet says since when ok';

  j := admin_get_file_holds();
  IF (j->>'cases')::int <> 1 OR (j->>'report_id')::uuid <> v_report THEN RAISE EXCEPTION 'FAIL: Seguridad reads %', j; END IF;
  PERFORM set_config('request.jwt.claims', '', true);

  -- 7. reminder: not before 30 days, once, again 30 days later
  INSERT INTO app_settings (key, value) VALUES ('admin_digest_email', 'probe@example.com') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
  ALTER TABLE admin_digest_queue DISABLE TRIGGER USER;
  FOR v_s IN SELECT unnest(ARRAY['29||0', '30||1', '31||0', '61|29|0', '61|30|1']) LOOP
    UPDATE file_holds SET held_at = now() - make_interval(days => split_part(v_s, '|', 1)::int),
           last_reminded_at = CASE WHEN split_part(v_s, '|', 2) <> '' THEN now() - make_interval(days => split_part(v_s, '|', 2)::int) ELSE last_reminded_at END WHERE id = v_hold;
    v_n := queue_file_hold_reminders();
    IF v_n <> split_part(v_s, '|', 3)::int THEN RAISE EXCEPTION 'FAIL: reminder %, queued %', v_s, v_n; END IF;
  END LOOP;
  o := o || E'\nreminder every 30 days, once ok';

  -- 8. the only ways out. The post was deleted above, so no return at all.
  FOREACH v_s IN ARRAY ARRAY['return|authority_says_delete|2026-12-20|', 'delete|authority_says_not_illegal|2026-12-20|false', 'delete|wrong_file|2026-12-20|',
                             'delete|authority_says_delete||', 'return|because|2026-12-20|', 'return|authority_says_not_illegal|2026-12-20|false', 'return|wrong_file||'] LOOP
    BEGIN
      PERFORM file_hold_release_start(v_hold, v_admin, v_report, split_part(v_s, '|', 1), split_part(v_s, '|', 2), nullif(split_part(v_s, '|', 3), '')::date, nullif(split_part(v_s, '|', 4), '')::boolean);
      RAISE EXCEPTION 'FAIL: accepted %', v_s;
    EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  UPDATE user_posts SET deleted_at = NULL WHERE id = v_post;
  FOREACH v_s IN ARRAY ARRAY['2026-12-20|', '2026-12-20|true', '|false'] LOOP
    BEGIN
      PERFORM file_hold_release_start(v_hold, v_admin, v_report, 'return', 'authority_says_not_illegal', nullif(split_part(v_s, '|', 1), '')::date, nullif(split_part(v_s, '|', 2), '')::boolean);
      RAISE EXCEPTION 'FAIL: accepted not illegal with %', v_s;
    EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  BEGIN PERFORM file_hold_release_start(v_hold, v_admin, gen_random_uuid(), 'return', 'wrong_file'); RAISE EXCEPTION 'FAIL: other report'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  SELECT state INTO v_s FROM file_holds WHERE id = v_hold;
  IF v_s <> 'held' THEN RAISE EXCEPTION 'FAIL: a refusal changed the hold to %', v_s; END IF;
  o := o || E'\neleven wrong releases refused, deleted post never published again ok';

  -- 9. a return that did not happen, half happened, happened
  PERFORM file_hold_release_start(v_hold, v_admin, v_report, 'return', 'authority_says_not_illegal', '2026-12-20', false);
  j := file_hold_release_finish(v_hold);
  IF j->>'state' <> 'held' THEN RAISE EXCEPTION 'FAIL: release without a move, %', j; END IF;
  PERFORM file_hold_release_start(v_hold, v_admin, v_report, 'return', 'authority_says_not_illegal', '2026-12-20', false);
  UPDATE storage.objects s SET bucket_id = f.bucket_id, name = f.object_path FROM file_hold_files f WHERE f.hold_id = v_hold AND f.object_path = v_path AND s.bucket_id = 'held-files' AND s.name = v_hold || '/' || f.id;
  j := file_hold_release_finish(v_hold);
  IF j->>'state' <> 'releasing' THEN RAISE EXCEPTION 'FAIL: half returned, %', j; END IF;
  PERFORM file_hold_release_start(v_hold, v_admin, v_report, 'return', 'authority_says_not_illegal', '2026-12-20', false);
  UPDATE storage.objects s SET bucket_id = f.bucket_id, name = f.object_path FROM file_hold_files f WHERE f.hold_id = v_hold AND s.bucket_id = 'held-files' AND s.name = v_hold || '/' || f.id;
  j := file_hold_release_finish(v_hold);
  IF j->>'state' <> 'returned' OR report_held_since(v_report) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: return, %', j; END IF;
  SELECT count(*) INTO v_n FROM storage.objects WHERE bucket_id = 'user-posts' AND name = ANY (v_paths);
  IF v_n <> v_files THEN RAISE EXCEPTION 'FAIL: % of % back at their address', v_n, v_files; END IF;
  o := o || E'\nreturn, every file at its own address ok';

  -- 10. profile photo: both files; changed meanwhile means it does not go back
  SELECT p.id, p.avatar_url INTO v_target, v_avatar FROM profiles p WHERE p.id <> v_admin AND EXISTS (SELECT 1 FROM file_hold_targets('profile_photo', p.id)) ORDER BY (p.avatar_full_url IS NOT NULL) DESC LIMIT 1;
  j := file_hold_start(v_admin, NULL, 'profile_photo', v_target); v_hold := (j->>'id')::uuid;
  v_n := jsonb_array_length(j->'files');
  UPDATE storage.objects s SET bucket_id = 'held-files', name = v_hold || '/' || f.id FROM file_hold_files f WHERE f.hold_id = v_hold AND s.bucket_id = f.bucket_id AND s.name = f.object_path;
  j := file_hold_finish(v_hold);
  IF NOT file_hold_can_return(v_hold) THEN RAISE EXCEPTION 'FAIL: photo could go back'; END IF;
  UPDATE profiles SET avatar_url = NULL, avatar_full_url = NULL WHERE id = v_target;
  IF file_hold_can_return(v_hold) IS NOT FALSE THEN RAISE EXCEPTION 'FAIL: a photo nobody shows would go back'; END IF;
  o := o || E'\nprofile photo, ' || v_n || ' file(s), not returned once changed ok';

  -- 11. a report about a profile: says what there is, holds nothing until told which
  SELECT p.id INTO v_target FROM profiles p WHERE p.role = 'player' AND p.id <> v_admin AND NOT EXISTS (SELECT 1 FROM gallery_photos g WHERE g.user_id = p.id) LIMIT 1;
  INSERT INTO storage.objects (bucket_id, name) SELECT 'gallery', v_target || '/probe' || n || '.jpg' FROM generate_series(1, 3) n;
  INSERT INTO gallery_photos (user_id, photo_url, order_index) SELECT v_target, 'https://x.supabase.co/storage/v1/object/public/gallery/' || v_target || '/probe' || n || '.jpg', n FROM generate_series(1, 3) n;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_target, 'user', v_target, 'probe', 'inappropriate_content') RETURNING id INTO v_report2;
  SELECT count(*) INTO v_n FROM file_holds;
  j := file_hold_start(v_admin, v_report2);
  IF j->>'state' <> 'needs_subject' OR (SELECT count(*) FROM file_holds) <> v_n THEN RAISE EXCEPTION 'FAIL: guessed, %', j; END IF;
  IF j::text ~ 'http|/storage/|\.(jpe?g|png|webp)' THEN RAISE EXCEPTION 'FAIL: the list has an address'; END IF;
  SELECT (x->>'subject_id')::uuid INTO v_photo FROM jsonb_array_elements(j->'items') x WHERE x->>'subject' = 'gallery_photo' AND (x->>'position')::int = 3;
  IF v_photo IS DISTINCT FROM (SELECT g.id FROM gallery_photos g WHERE g.user_id = v_target ORDER BY g.order_index DESC, g.created_at DESC OFFSET 2 LIMIT 1) THEN RAISE EXCEPTION 'FAIL: the third photo is another one'; END IF;
  j := file_hold_start(v_admin, v_report2, 'gallery_photo', v_photo); v_hold := (j->>'id')::uuid;
  UPDATE storage.objects s SET bucket_id = 'held-files', name = v_hold || '/' || f.id FROM file_hold_files f WHERE f.hold_id = v_hold AND s.bucket_id = f.bucket_id AND s.name = f.object_path;
  j := file_hold_finish(v_hold);
  IF j->>'state' <> 'held' OR j->'still_public' <> '[]'::jsonb THEN RAISE EXCEPTION 'FAIL: gallery photo, %', j; END IF;
  IF NOT file_hold_can_return(v_hold) THEN RAISE EXCEPTION 'FAIL: gallery photo could go back'; END IF;
  DELETE FROM gallery_photos WHERE id = v_photo;
  IF file_hold_can_return(v_hold) IS NOT FALSE THEN RAISE EXCEPTION 'FAIL: a photo out of the gallery would go back'; END IF;
  o := o || E'\nprofile report asks which photo, the third is the third, not returned once deleted ok';

  -- 12. when the copies were last told to go
  PERFORM file_hold_copies(v_hold, false, true);
  j := file_hold_get(v_hold);
  IF (j->>'seconds_since_purge')::int <> 0 THEN RAISE EXCEPTION 'FAIL: purge time %', j; END IF;
  PERFORM file_hold_copies(v_hold, true, NULL);
  j := file_hold_get(v_hold);
  IF j->>'copies_closed_at' IS NULL OR j->>'seconds_since_purge' IS NULL THEN RAISE EXCEPTION 'FAIL: closed %', j; END IF;
  PERFORM file_hold_copies(v_hold, false, false);
  j := file_hold_get(v_hold);
  IF j->>'copies_closed_at' IS NOT NULL OR j->>'seconds_since_purge' IS NOT NULL THEN RAISE EXCEPTION 'FAIL: failed purge %', j; END IF;
  o := o || E'\npurge times ok';

  -- 13. video: nothing to move, survives its row, ends only with Cloudflare''s word
  SELECT v.id INTO v_vid FROM player_videos v WHERE v.cf_uid IS NOT NULL LIMIT 1;
  IF v_vid IS NULL THEN o := o || E'\nvideo: none on this database, not tried'; ELSE
    j := file_hold_start(v_admin, v_report, 'video', v_vid); v_hold := (j->>'id')::uuid;
    j := file_hold_finish(v_hold);
    IF j->>'state' <> 'held' THEN RAISE EXCEPTION 'FAIL: video hold, %', j; END IF;
    DELETE FROM player_videos WHERE id = v_vid;
    IF NOT EXISTS (SELECT 1 FROM file_hold_files WHERE hold_id = v_hold AND active AND stream_uid IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: the hold went with the row'; END IF;
    IF file_hold_can_return(v_hold) IS NOT FALSE THEN RAISE EXCEPTION 'FAIL: deleted video would go back'; END IF;
    PERFORM file_hold_release_start(v_hold, v_admin, v_report, 'delete', 'authority_says_delete', '2026-12-20', NULL, 'EXP-1/2026');
    j := file_hold_release_finish(v_hold, false);
    IF j->>'state' = 'deleted' THEN RAISE EXCEPTION 'FAIL: video not deleted by Cloudflare'; END IF;
    PERFORM file_hold_release_start(v_hold, v_admin, v_report, 'delete', 'authority_says_delete', '2026-12-20', NULL, 'EXP-1/2026');
    j := file_hold_release_finish(v_hold, true);
    IF j->>'state' <> 'deleted' THEN RAISE EXCEPTION 'FAIL: video deleted, %', j; END IF;
    o := o || E'\nvideo ok';
  END IF;
  SELECT count(*) INTO v_n FROM admin_audit_logs WHERE action IN ('hold_file', 'release_file') AND metadata::text LIKE '%' || v_path || '%';
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL: an address in the log'; END IF;
  o := o || E'\nlog has ids only ok';
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
