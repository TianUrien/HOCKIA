-- Probe: reported photos and videos are kept, removed videos are deleted
-- (20261228120000). Run against staging after the migration. Rolled back.
--
-- Expected: every line of the final message ends in "ok".
BEGIN;
CREATE FUNCTION pg_temp.due(p_uid text) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.video_cleanup_eligible(p_limit => 5000) e WHERE e.stream_uid = p_uid) $$;
DO $t$
DECLARE
  o text := ''; v_admin uuid; v_owner uuid; v_photo text; v_report uuid; v_post uuid; v_post2 uuid; v_v1 uuid; v_v2 uuid; v_v3 uuid; v_n int; fn text; v_t text; v_utc timestamptz := timezone('utc', now()); j jsonb;
  u1 constant text := repeat('a', 32); u2 constant text := repeat('b', 32); u3 constant text := repeat('c', 32);
BEGIN
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('report_still_open', 'note_reported_profile_photo', 'video_has_open_report', 'keep_reported_video', 'video_cleanup_eligible', 'video_cleanup_result', 'purge_kept_videos') LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: % can be run by members', fn; END IF;
  END LOOP;
  FOREACH v_t IN ARRAY ARRAY['kept_videos', 'reported_profile_photos'] LOOP
    IF has_table_privilege('anon', v_t, 'select') OR has_table_privilege('authenticated', v_t, 'select') OR has_table_privilege('service_role', v_t, 'update') THEN RAISE EXCEPTION 'FAIL: grants on %', v_t; END IF;
  END LOOP;
  o := o || E'\nclosed to members ok';

  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT p.id INTO v_owner FROM profiles p WHERE p.role = 'player' AND p.id <> v_admin AND EXISTS (SELECT 1 FROM file_hold_targets('profile_photo', p.id)) LIMIT 1;

  -- 1. the profile photo of the report, changed afterwards
  SELECT t.object_path INTO v_photo FROM file_hold_targets('profile_photo', v_owner) t LIMIT 1;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_owner, 'user', v_owner, 'probe', 'impersonation') RETURNING id INTO v_report;
  IF NOT EXISTS (SELECT 1 FROM reported_profile_photos k WHERE k.report_id = v_report AND k.object_path = v_photo) THEN RAISE EXCEPTION 'FAIL: the photo was not noted'; END IF;
  UPDATE profiles SET avatar_url = NULL, avatar_full_url = NULL WHERE id = v_owner;
  -- Changed since: listed as its own item, and holding it takes that photo, not today's.
  UPDATE profiles SET avatar_url = 'https://ivjkdaylalhsteyyclvl.supabase.co/storage/v1/object/public/avatars/' || v_owner || '/newer.jpg' WHERE id = v_owner;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(file_hold_profile_items(v_owner)) x WHERE x->>'subject' = 'reported_photo' AND x->>'subject_id' = v_report::text AND (x->>'changed_since_the_report')::boolean) THEN RAISE EXCEPTION 'FAIL: the reported photo is not in the list'; END IF;
  j := file_hold_start(v_admin, v_report, 'reported_photo', v_report);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'files') f WHERE f->>'object_path' = v_photo) OR j::text LIKE '%newer.jpg%' THEN RAISE EXCEPTION 'FAIL: it held another photo: %', j; END IF;
  DELETE FROM file_holds WHERE id = (j->>'id')::uuid;
  DELETE FROM storage_cleanup_queue WHERE bucket_id = 'avatars' AND object_path = v_photo;
  INSERT INTO storage_cleanup_queue (bucket_id, object_path, reason, queued_at) VALUES ('avatars', v_photo, 'probe', now() - interval '40 days');
  SELECT count(*) INTO v_n FROM storage_cleanup_eligible(interval '7 days', 200, 100000) e WHERE e.bucket_id = 'avatars' AND e.object_path = v_photo;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL: the reported photo would be deleted'; END IF;
  UPDATE user_reports SET status = 'resolved', reviewed_at = now() - interval '6 days' WHERE id = v_report;
  SELECT count(*) INTO v_n FROM storage_cleanup_eligible(interval '7 days', 200, 100000) e WHERE e.bucket_id = 'avatars' AND e.object_path = v_photo;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL: deleted 6 days after the report closed'; END IF;
  UPDATE user_reports SET reviewed_at = now() - interval '8 days' WHERE id = v_report;
  SELECT count(*) INTO v_n FROM storage_cleanup_eligible(interval '7 days', 200, 100000) e WHERE e.bucket_id = 'avatars' AND e.object_path = v_photo;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FAIL: kept 8 days after the report closed'; END IF;
  o := o || E'\nreported profile photo kept until 7 days after ok';

  -- 2. a video its owner deletes: no report, then with one
  INSERT INTO player_videos (user_id, kind, title, visibility, provider, cf_uid, status) VALUES (v_owner, 'highlight', 'probe', 'public', 'cloudflare', u1, 'ready') RETURNING id INTO v_v1;
  IF keep_reported_video(v_v1) OR EXISTS (SELECT 1 FROM kept_videos WHERE stream_uid = u1) THEN RAISE EXCEPTION 'FAIL: kept with no report'; END IF;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_owner, 'video', v_v1, 'probe', 'inappropriate_content') RETURNING id INTO v_report;
  IF NOT keep_reported_video(v_v1) THEN RAISE EXCEPTION 'FAIL: a reported video was not kept'; END IF;
  -- The line is written and the row could not be deleted: one file, not two.
  IF (SELECT count(*) FROM file_hold_targets('video', v_v1)) <> 1 THEN RAISE EXCEPTION 'FAIL: the same video twice'; END IF;
  j := file_hold_start(v_admin, v_report, 'video', v_v1);
  DELETE FROM file_holds WHERE id = (j->>'id')::uuid;
  DELETE FROM player_videos WHERE id = v_v1;
  IF pg_temp.due(u1) THEN RAISE EXCEPTION 'FAIL: deleted with the report open'; END IF;
  IF NOT EXISTS (SELECT 1 FROM file_hold_targets('video', v_v1) t WHERE t.stream_uid = u1) THEN RAISE EXCEPTION 'FAIL: it could not be held any more'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(file_hold_profile_items(v_owner)) x WHERE x->>'subject_id' = v_v1::text AND (x->>'deleted_by_its_owner')::boolean) THEN RAISE EXCEPTION 'FAIL: not in the list of a profile report'; END IF;
  UPDATE kept_videos SET owner_id = NULL WHERE stream_uid = u1;  -- what deleting the account leaves
  IF NOT pg_temp.due(u1) THEN RAISE EXCEPTION 'FAIL: the account is gone and the file waits for the report'; END IF;
  UPDATE kept_videos SET owner_id = v_owner WHERE stream_uid = u1;
  UPDATE user_reports SET status = 'dismissed', reviewed_at = now() - interval '6 days' WHERE id = v_report;
  IF pg_temp.due(u1) THEN RAISE EXCEPTION 'FAIL: deleted 6 days after'; END IF;
  UPDATE user_reports SET reviewed_at = now() - interval '8 days' WHERE id = v_report;
  IF NOT pg_temp.due(u1) THEN RAISE EXCEPTION 'FAIL: still kept 8 days after'; END IF;
  PERFORM video_cleanup_result(u1, v_v1, 'Cloudflare did not delete it');
  IF NOT pg_temp.due(u1) OR (SELECT attempts FROM kept_videos WHERE stream_uid = u1) <> 1 THEN RAISE EXCEPTION 'FAIL: a failure is not tried again'; END IF;
  PERFORM video_cleanup_result(u1, v_v1, NULL);
  IF pg_temp.due(u1) THEN RAISE EXCEPTION 'FAIL: asked again once gone'; END IF;
  IF purge_kept_videos() <> 0 THEN RAISE EXCEPTION 'FAIL: purged early'; END IF;
  UPDATE kept_videos SET deleted_at = now() - interval '31 days' WHERE stream_uid = u1;
  IF purge_kept_videos() <> 1 THEN RAISE EXCEPTION 'FAIL: the line stayed'; END IF;
  o := o || E'\nvideo deleted by its owner ok';

  -- 3. a video we took down: 29 days, 31 days, restored, held
  INSERT INTO player_videos (user_id, kind, title, visibility, provider, cf_uid, status) VALUES (v_owner, 'highlight', 'probe', 'public', 'cloudflare', u2, 'removed') RETURNING id INTO v_v2;
  INSERT INTO content_takedowns (content_type, content_id, author_id, admin_id, created_at) VALUES ('video', v_v2, v_owner, NULL, v_utc - interval '29 days');
  IF pg_temp.due(u2) THEN RAISE EXCEPTION 'FAIL: deleted while it can be undone'; END IF;
  UPDATE content_takedowns SET created_at = v_utc - interval '31 days' WHERE content_id = v_v2;
  IF NOT pg_temp.due(u2) THEN RAISE EXCEPTION 'FAIL: a video we took down stays for ever'; END IF;
  UPDATE content_takedowns SET restored_at = v_utc WHERE content_id = v_v2;
  IF pg_temp.due(u2) THEN RAISE EXCEPTION 'FAIL: a restored video would be deleted'; END IF;
  UPDATE content_takedowns SET restored_at = NULL WHERE content_id = v_v2;
  PERFORM file_hold_start(v_admin, NULL, 'video', v_v2);
  IF pg_temp.due(u2) THEN RAISE EXCEPTION 'FAIL: a held video would be deleted'; END IF;
  o := o || E'\nvideo we took down ok';

  -- 4. a video inside a post: live, deleted by its owner, in another live post, taken down by us
  INSERT INTO player_videos (user_id, kind, title, visibility, provider, cf_uid, status) VALUES (v_owner, 'post', 'probe', 'public', 'cloudflare', u3, 'ready') RETURNING id INTO v_v3;
  IF pg_temp.due(u3) THEN RAISE EXCEPTION 'FAIL: a video still in the composer'; END IF;
  INSERT INTO user_posts (author_id, content, images) VALUES (v_owner, 'probe', jsonb_build_array(jsonb_build_object('video_id', v_v3::text, 'order', 0))) RETURNING id INTO v_post;
  IF pg_temp.due(u3) THEN RAISE EXCEPTION 'FAIL: the post is live'; END IF;
  UPDATE user_posts SET deleted_at = v_utc WHERE id = v_post;
  IF NOT pg_temp.due(u3) THEN RAISE EXCEPTION 'FAIL: the video of a deleted post stays'; END IF;
  INSERT INTO user_posts (author_id, content, images) SELECT author_id, 'probe 2', images FROM user_posts WHERE id = v_post RETURNING id INTO v_post2;
  IF pg_temp.due(u3) THEN RAISE EXCEPTION 'FAIL: another post shows it'; END IF;
  UPDATE user_posts SET deleted_at = v_utc WHERE id = v_post2;
  INSERT INTO content_takedowns (content_type, content_id, author_id, admin_id, created_at) VALUES ('post', v_post, v_owner, NULL, v_utc - interval '29 days');
  IF pg_temp.due(u3) THEN RAISE EXCEPTION 'FAIL: our takedown can still be undone'; END IF;
  UPDATE content_takedowns SET created_at = v_utc - interval '31 days' WHERE content_id = v_post;
  IF NOT pg_temp.due(u3) THEN RAISE EXCEPTION 'FAIL: the video of a post we took down stays'; END IF;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_owner, 'post', v_post, 'probe', 'inappropriate_content');
  IF pg_temp.due(u3) THEN RAISE EXCEPTION 'FAIL: its post has an open report'; END IF;
  o := o || E'\nvideo of a post ok';

  -- 5. club photos are counted in the order the club's gallery shows them (fault 83)
  SELECT m.club_id INTO v_owner FROM club_media m GROUP BY m.club_id HAVING count(*) > 1 LIMIT 1;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'FAIL: no club with two photos to look at'; END IF;
  IF (SELECT x->>'subject_id' FROM jsonb_array_elements(file_hold_profile_items(v_owner)) x WHERE x->>'subject' = 'club_photo' AND (x->>'position')::int = 1)
     IS DISTINCT FROM (SELECT m.id::text FROM club_media m WHERE m.club_id = v_owner ORDER BY m.is_featured DESC, m.order_index DESC, m.created_at DESC LIMIT 1) THEN RAISE EXCEPTION 'FAIL: club photo order'; END IF;
  o := o || E'\nclub photo order ok';

  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
