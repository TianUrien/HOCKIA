-- Probe: a hold that ends with "not illegal, breaks our rules", its undo, and
-- the two cases nobody could end (20261229100000, with the notice of 20261230100000). Run against
-- staging after both. Rolled back. Expected: every line ends in "ok".
BEGIN;
DO $t$
DECLARE
  o text := ''; v_admin uuid; v_player uuid; h uuid; h2 uuid; v_rep uuid; v_post uuid; v_photo uuid; v_opp uuid; v_club uuid; v_vid uuid; fn text; j jsonb; v_a uuid; v_b uuid; v_avatar text;
  v_today date := (now() AT TIME ZONE 'utc')::date; v_url constant text := 'https://ivjkdaylalhsteyyclvl.supabase.co/storage/v1/object/public/';
  u constant text := repeat('d', 32);
BEGIN
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'file\_hold%' OR p.proname IN ('report_held_since', 'content_has_held_files')) LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: % can be run by members', fn; END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'file_hold_taken', 'select') OR has_table_privilege('service_role', 'file_hold_taken', 'select') THEN RAISE EXCEPTION 'FAIL: grants'; END IF;
  o := o || E'\nclosed to members ok';
  SELECT x.id INTO v_admin FROM auth.users x WHERE (x.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT p.id INTO v_player FROM profiles p WHERE p.role = 'player' AND p.id <> v_admin AND p.avatar_url IS NOT NULL AND EXISTS (SELECT 1 FROM file_hold_targets('profile_photo', p.id)) AND NOT coalesce(p.is_blocked, false) LIMIT 1;

  -- 1. a post with a photo: comes down, waits, undo publishes nothing, return puts it back
  INSERT INTO storage.objects (bucket_id, name) VALUES ('user-posts', v_player || '/probe-1.jpg');
  INSERT INTO user_posts (author_id, content, images) VALUES (v_player, 'probe', jsonb_build_array(jsonb_build_object('url', v_url || 'user-posts/' || v_player || '/probe-1.jpg', 'order', 0))) RETURNING id INTO v_post;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_player, 'post', v_post, 'probe', 'inappropriate_content') RETURNING id INTO v_rep;
  h := (file_hold_start(v_admin, v_rep)->>'id')::uuid;
  UPDATE storage.objects SET bucket_id = 'held-files', name = h || '/' || (SELECT id FROM file_hold_files WHERE hold_id = h) WHERE bucket_id = 'user-posts' AND name = v_player || '/probe-1.jpg';
  IF file_hold_finish(h)->>'state' <> 'held' THEN RAISE EXCEPTION 'FAIL: not held'; END IF;
  BEGIN PERFORM file_hold_release_start(h, v_admin, v_rep, 'return', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}'); RAISE EXCEPTION 'FAIL: returned though it breaks the rules';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  j := file_hold_release_start(h, v_admin, v_rep, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  IF j->>'state' <> 'waiting' OR (j->>'delete_on')::date <> v_today + 30 THEN RAISE EXCEPTION 'FAIL: %', j; END IF;
  IF (SELECT deleted_at FROM user_posts WHERE id = v_post) IS NULL OR NOT EXISTS (SELECT 1 FROM content_takedowns WHERE content_id = v_post) THEN RAISE EXCEPTION 'FAIL: the post is still live'; END IF;
  IF report_held_since(v_rep) IS NULL OR NOT content_has_held_files('post', v_post) THEN RAISE EXCEPTION 'FAIL: not protected while it waits'; END IF;
  UPDATE file_holds SET held_at = now() - interval '61 days' WHERE id = h;
  PERFORM queue_file_hold_reminders();
  IF EXISTS (SELECT 1 FROM admin_digest_queue WHERE payload->>'report_id' = v_rep::text) THEN RAISE EXCEPTION 'FAIL: reminded while it waits'; END IF;
  IF file_holds_due() <> '[]'::jsonb THEN RAISE EXCEPTION 'FAIL: due today'; END IF;
  j := file_hold_undo(h, v_admin, v_rep);
  IF j->>'state' <> 'held' OR (SELECT deleted_at FROM user_posts WHERE id = v_post) IS NULL THEN RAISE EXCEPTION 'FAIL: undo published it'; END IF;
  IF file_hold_original(h) <> 'there' THEN RAISE EXCEPTION 'FAIL: undone, and it has nowhere to go: %', file_hold_original(h); END IF;
  PERFORM file_hold_release_start(h, v_admin, v_rep, 'return', 'authority_says_not_illegal', v_today, false);
  UPDATE storage.objects SET bucket_id = 'user-posts', name = v_player || '/probe-1.jpg' WHERE bucket_id = 'held-files' AND name LIKE h || '/%';
  -- On its own line: one statement does not see what a function in it changed.
  j := file_hold_release_finish(h);
  IF j->>'state' <> 'returned' OR (SELECT deleted_at FROM user_posts WHERE id = v_post) IS NOT NULL
     OR (SELECT restored_at FROM content_takedowns WHERE content_id = v_post) IS NULL OR EXISTS (SELECT 1 FROM storage_cleanup_queue WHERE object_path = v_player || '/probe-1.jpg' AND processed_at IS NULL) THEN RAISE EXCEPTION 'FAIL: return did not put the post back'; END IF;
  o := o || E'\npost: down, undo, return ok';

  -- 2. a gallery photo: its row goes, comes back the same; then its day comes
  INSERT INTO storage.objects (bucket_id, name) VALUES ('gallery', v_player || '/probe-2.jpg');
  INSERT INTO gallery_photos (user_id, photo_url, order_index, caption) VALUES (v_player, v_url || 'gallery/' || v_player || '/probe-2.jpg', 7, 'probe') RETURNING id INTO v_photo;
  h := (file_hold_start(v_admin, NULL, 'gallery_photo', v_photo)->>'id')::uuid;
  UPDATE storage.objects SET bucket_id = 'held-files', name = h || '/' || (SELECT id FROM file_hold_files WHERE hold_id = h) WHERE bucket_id = 'gallery' AND name = v_player || '/probe-2.jpg';
  PERFORM file_hold_finish(h);
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  IF EXISTS (SELECT 1 FROM gallery_photos WHERE id = v_photo) THEN RAISE EXCEPTION 'FAIL: an empty photo stays in the gallery'; END IF;
  PERFORM file_hold_undo(h, v_admin, NULL);
  PERFORM file_hold_release_start(h, v_admin, NULL, 'return', 'authority_says_not_illegal', v_today, false);
  UPDATE storage.objects SET bucket_id = 'gallery', name = v_player || '/probe-2.jpg' WHERE bucket_id = 'held-files' AND name LIKE h || '/%';
  PERFORM file_hold_release_finish(h);
  IF NOT EXISTS (SELECT 1 FROM gallery_photos WHERE id = v_photo AND caption = 'probe' AND order_index = 7) OR EXISTS (SELECT 1 FROM file_hold_taken) THEN RAISE EXCEPTION 'FAIL: the photo did not come back as it was'; END IF;
  h := (file_hold_start(v_admin, NULL, 'gallery_photo', v_photo)->>'id')::uuid;
  UPDATE storage.objects SET bucket_id = 'held-files', name = h || '/' || (SELECT id FROM file_hold_files WHERE hold_id = h) WHERE bucket_id = 'gallery' AND name = v_player || '/probe-2.jpg';
  PERFORM file_hold_finish(h);
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  UPDATE file_holds SET delete_on = v_today + 1 WHERE id = h;
  IF file_holds_due() <> '[]'::jsonb THEN RAISE EXCEPTION 'FAIL: due a day early'; END IF;
  UPDATE file_hold_notices SET state = 'sent', sent_at = now() WHERE hold_id = h AND state = 'pending';
  UPDATE file_holds SET delete_on = v_today WHERE id = h;
  IF jsonb_array_length(file_holds_due()) <> 1 THEN RAISE EXCEPTION 'FAIL: not due on its day'; END IF;
  IF file_hold_release_finish(h)->>'state' <> 'waiting' THEN RAISE EXCEPTION 'FAIL: a night that deleted nothing must try again'; END IF;
  PERFORM file_holds_due();
  DELETE FROM storage.objects WHERE bucket_id = 'held-files' AND name LIKE h || '/%';
  j := file_hold_release_finish(h);
  IF j->>'state' <> 'deleted' OR EXISTS (SELECT 1 FROM file_hold_taken) THEN RAISE EXCEPTION 'FAIL: not deleted, or its text stayed'; END IF;
  o := o || E'\ngallery photo: gone from the gallery, back as it was, deleted on its day ok';

  -- 3. a profile photo: no empty photo, and never over a newer one
  SELECT avatar_url INTO v_avatar FROM profiles WHERE id = v_player;
  h := (file_hold_start(v_admin, NULL, 'profile_photo', v_player)->>'id')::uuid;
  UPDATE file_holds SET state = 'held' WHERE id = h;
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  IF (SELECT avatar_url FROM profiles WHERE id = v_player) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: the profile still names the photo'; END IF;
  PERFORM file_hold_undo(h, v_admin, NULL);
  UPDATE profiles SET avatar_url = v_url || 'avatars/' || v_player || '/newer.jpg' WHERE id = v_player;
  IF file_hold_original(h) <> 'unclear' THEN RAISE EXCEPTION 'FAIL: it would go over a newer photo'; END IF;
  -- 4. nobody can tell: only on the founder's word
  BEGIN PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'wrong_file'); RAISE EXCEPTION 'FAIL: deleted without the founder';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  IF NOT (file_hold_release_start(h, v_admin, NULL, 'delete', 'wrong_file', NULL, NULL, NULL, true)->>'founder_decided')::boolean THEN RAISE EXCEPTION 'FAIL: no mark'; END IF;
  UPDATE file_hold_files SET active = false WHERE hold_id = h; UPDATE file_holds SET state = 'deleted' WHERE id = h;
  o := o || E'\nprofile photo, and the founder''s word ok';

  -- the sheet offers the reported photo only when it changed and nobody holds it
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  UPDATE profiles SET avatar_url = v_avatar WHERE id = v_player;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_player, 'user', v_player, 'probe', 'impersonation') RETURNING id INTO v_rep;
  IF admin_get_report_detail(v_rep)->>'reported_photo' IS NOT NULL THEN RAISE EXCEPTION 'FAIL: offered though it did not change'; END IF;
  UPDATE profiles SET avatar_url = v_url || 'avatars/' || v_player || '/newer.jpg', avatar_full_url = NULL WHERE id = v_player;
  IF admin_get_report_detail(v_rep)->>'reported_photo' IS NULL THEN RAISE EXCEPTION 'FAIL: the reported photo is not offered'; END IF;
  h := (file_hold_start(v_admin, v_rep, 'reported_photo', v_rep)->>'id')::uuid; UPDATE file_holds SET state = 'held' WHERE id = h;
  j := admin_get_report_detail(v_rep);
  IF j->>'reported_photo' IS NOT NULL OR NOT (j->>'held_open')::boolean THEN RAISE EXCEPTION 'FAIL: offered while it is held'; END IF;
  -- Changed by somebody else: nobody can say. Changed by its owner: known, though no hold existed then.
  IF file_hold_original(h) <> 'unclear' THEN RAISE EXCEPTION 'FAIL: said gone, and the owner did not do it'; END IF;
  UPDATE file_hold_files SET active = false WHERE hold_id = h; DELETE FROM file_holds WHERE id = h;
  UPDATE profiles SET avatar_url = v_avatar WHERE id = v_player;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  UPDATE profiles SET avatar_url = v_url || 'avatars/' || v_player || '/newer.jpg', avatar_full_url = NULL WHERE id = v_player;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  h := (file_hold_start(v_admin, v_rep, 'reported_photo', v_rep)->>'id')::uuid; UPDATE file_holds SET state = 'held' WHERE id = h;
  IF file_hold_original(h) <> 'gone' THEN RAISE EXCEPTION 'FAIL: the owner changed it and the hold does not know: %', file_hold_original(h); END IF;
  -- Its owner had already removed it: nothing to undo, so no 30 days.
  j := file_hold_release_start(h, v_admin, v_rep, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  IF j->>'state' <> 'releasing' OR j->>'delete_on' IS NOT NULL OR NOT EXISTS (SELECT 1 FROM file_holds WHERE id = h AND breaks_rules AND original_gone) THEN
    RAISE EXCEPTION 'FAIL: it waits though its owner had removed it: %', j;
  END IF;
  UPDATE file_hold_files SET owner_removed_at = NULL WHERE hold_id = h;
  UPDATE file_holds SET state = 'held', release_result = NULL, release_reason = NULL, answer_date = NULL, breaks_rules = NULL, original_gone = NULL WHERE id = h;
  PERFORM file_hold_release_start(h, v_admin, v_rep, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  j := admin_get_report_detail(v_rep);
  IF (j->>'files_deleted_on')::date <> v_today + 30 OR (j->>'held_open')::boolean OR (admin_get_file_holds()->>'cases')::int <> (SELECT count(*) FROM file_holds WHERE state = 'held') THEN RAISE EXCEPTION 'FAIL: what the portal says: %', j; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  o := o || E'\nthe report sheet ok';

  -- 5. two files, one still shown: each by its own rule
  INSERT INTO storage.objects (bucket_id, name) VALUES ('gallery', v_player || '/probe-a.jpg'), ('gallery', v_player || '/probe-b.jpg');
  INSERT INTO gallery_photos (user_id, photo_url, order_index) VALUES (v_player, v_url || 'gallery/' || v_player || '/probe-a.jpg', 8);
  h := (file_hold_start(v_admin, NULL, NULL, NULL, jsonb_build_array(jsonb_build_object('bucket', 'gallery', 'path', v_player || '/probe-a.jpg'), jsonb_build_object('bucket', 'gallery', 'path', v_player || '/probe-b.jpg')))->>'id')::uuid;
  UPDATE storage.objects x SET bucket_id = 'held-files', name = h || '/' || f.id FROM file_hold_files f WHERE f.hold_id = h AND x.bucket_id = 'gallery' AND x.name = f.object_path;
  PERFORM file_hold_finish(h);
  SELECT id INTO v_a FROM file_hold_files WHERE hold_id = h AND object_path LIKE '%probe-a.jpg'; SELECT id INTO v_b FROM file_hold_files WHERE hold_id = h AND object_path LIKE '%probe-b.jpg';
  UPDATE file_hold_files SET owner_removed_at = now() WHERE id = v_b;
  IF file_hold_original(h) <> 'partly' THEN RAISE EXCEPTION 'FAIL: partly'; END IF;
  BEGIN PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'wrong_file', p_file_ids => ARRAY[v_a]); RAISE EXCEPTION 'FAIL: deleted one that is still shown';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  IF (SELECT count(*) FROM file_hold_files WHERE hold_id = h) <> 2 THEN RAISE EXCEPTION 'FAIL: a refused release split the hold'; END IF;
  j := file_hold_release_start(h, v_admin, NULL, 'delete', 'wrong_file', p_file_ids => ARRAY[v_b]); h2 := (j->>'id')::uuid;
  IF h2 = h OR NOT (j->'files'->0->>'kept')::boolean OR j->'files'->0->>'folder' <> h::text THEN RAISE EXCEPTION 'FAIL: the split lost the copy: %', j; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'held-files' AND name = h || '/' || v_b;
  j := file_hold_release_finish(h2);
  IF j->>'state' <> 'deleted' OR file_hold_original(h) <> 'there' THEN RAISE EXCEPTION 'FAIL: the rest'; END IF;
  o := o || E'\nsome shown and some not ok';

  -- 6. a video and a cover; first, a reported video its owner had already deleted
  INSERT INTO kept_videos (stream_uid, video_id, owner_id, reason) VALUES (repeat('e', 32), gen_random_uuid(), v_player, 'owner') RETURNING video_id INTO v_vid;
  h := (file_hold_start(v_admin, NULL, 'video', v_vid)->>'id')::uuid;
  IF file_hold_original(h) <> 'gone' THEN RAISE EXCEPTION 'FAIL: its owner deleted that video: %', file_hold_original(h); END IF;
  INSERT INTO player_videos (user_id, kind, title, visibility, provider, cf_uid, status) VALUES (v_player, 'highlight', 'probe', 'public', 'cloudflare', u, 'ready') RETURNING id INTO v_vid;
  h := (file_hold_start(v_admin, NULL, 'video', v_vid)->>'id')::uuid; PERFORM file_hold_finish(h);
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  IF (SELECT status FROM player_videos WHERE id = v_vid) <> 'removed' THEN RAISE EXCEPTION 'FAIL: the video is still shown'; END IF;
  UPDATE file_hold_notices SET state = 'sent', sent_at = now() WHERE hold_id = h AND state = 'pending';
  UPDATE file_holds SET delete_on = v_today WHERE id = h; PERFORM file_holds_due();
  IF file_hold_release_finish(h, false)->>'state' <> 'waiting' THEN RAISE EXCEPTION 'FAIL: Cloudflare refused and it says deleted'; END IF;
  PERFORM file_holds_due();
  j := file_hold_release_finish(h, true);
  IF j->>'state' <> 'deleted' OR NOT EXISTS (SELECT 1 FROM kept_videos WHERE stream_uid = u AND deleted_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: the video'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  j := admin_restore_content((SELECT id FROM content_takedowns WHERE content_id = v_vid));
  IF (j->>'success')::boolean OR j->>'error' NOT LIKE 'Its files were deleted%' THEN RAISE EXCEPTION 'FAIL: restoring what was deleted says: %', j; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  IF NOT content_has_held_files('video', v_vid) THEN RAISE EXCEPTION 'FAIL: Restaurar is offered with no file'; END IF;
  SELECT id INTO v_opp FROM opportunities WHERE club_id IS NOT NULL AND taken_down_at IS NULL LIMIT 1;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('role-covers', v_player || '/probe-c.jpg');
  UPDATE opportunities SET cover_url = v_url || 'role-covers/' || v_player || '/probe-c.jpg' WHERE id = v_opp;
  h := (file_hold_start(v_admin, NULL, 'opportunity_cover', v_opp)->>'id')::uuid; UPDATE file_holds SET state = 'held' WHERE id = h;
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
  IF (SELECT cover_url FROM opportunities WHERE id = v_opp) IS NOT NULL OR file_hold_original(h) <> 'there' THEN RAISE EXCEPTION 'FAIL: the cover'; END IF;
  o := o || E'\nvideo and cover ok';

  -- 7. a club's photo and a photo in someone's journey: down, and back as they were
  SELECT p.id INTO v_club FROM profiles p WHERE p.role = 'club' AND NOT coalesce(p.is_blocked, false) LIMIT 1;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('club-media', v_club || '/probe-d.jpg'), ('journey', v_player || '/probe-e.jpg');
  INSERT INTO club_media (club_id, file_url, file_name, file_size, caption, order_index)
  VALUES (v_club, v_url || 'club-media/' || v_club || '/probe-d.jpg', 'probe-d.jpg', 1, 'probe', 77) RETURNING id INTO v_a;
  INSERT INTO career_history (user_id, club_name, position_role, years, division_league, image_url)
  VALUES (v_player, 'probe', 'probe', '2020', 'probe', v_url || 'journey/' || v_player || '/probe-e.jpg') RETURNING id INTO v_b;
  FOR i IN 1..2 LOOP
    h := (file_hold_start(v_admin, NULL, (ARRAY['club_photo', 'journey_photo'])[i], (ARRAY[v_a, v_b])[i])->>'id')::uuid;
    UPDATE storage.objects x SET bucket_id = 'held-files', name = h || '/' || f.id FROM file_hold_files f WHERE f.hold_id = h AND x.bucket_id = f.bucket_id AND x.name = f.object_path;
    PERFORM file_hold_finish(h);
    PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => '{"reason":"violence"}');
    IF (i = 1 AND EXISTS (SELECT 1 FROM club_media WHERE id = v_a)) OR (i = 2 AND (SELECT image_url FROM career_history WHERE id = v_b) IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: still shown (%)', i; END IF;
    PERFORM file_hold_undo(h, v_admin, NULL);
    IF file_hold_original(h) <> 'there' THEN RAISE EXCEPTION 'FAIL: nowhere to go back to (%): %', i, file_hold_original(h); END IF;
    PERFORM file_hold_release_start(h, v_admin, NULL, 'return', 'authority_says_not_illegal', v_today, false);
    UPDATE storage.objects x SET bucket_id = f.bucket_id, name = f.object_path FROM file_hold_files f WHERE f.hold_id = h AND x.bucket_id = 'held-files' AND x.name = h || '/' || f.id;
    j := file_hold_release_finish(h);
    IF j->>'state' <> 'returned' THEN RAISE EXCEPTION 'FAIL: not returned (%): %', i, j; END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM club_media WHERE id = v_a AND caption = 'probe' AND order_index = 77 AND file_url LIKE '%probe-d.jpg')
     OR NOT EXISTS (SELECT 1 FROM career_history WHERE id = v_b AND image_url LIKE '%probe-e.jpg')
     OR EXISTS (SELECT 1 FROM storage_cleanup_queue WHERE object_path LIKE '%/probe-_.jpg' AND processed_at IS NULL AND object_path ~ 'probe-[de]') THEN
    RAISE EXCEPTION 'FAIL: it did not come back as it was';
  END IF;
  o := o || E'\nclub photo and journey photo ok';
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
