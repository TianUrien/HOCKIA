-- Probe: files that may be evidence are not deleted, and a blocked account
-- cannot write (20261225130000). Run against staging after the migration.
-- Everything is rolled back.
--
-- Expected in the final message:
--   storage_cleanup_eligible: anon f, authenticated f, service_role t
--   the pre-request function is set on the authenticator role
--   takedown queues the post's photos; 0 eligible while it can be undone;
--     all eligible after 31 days
--   restore: post live, 0 queue rows left; a stale row for a live post: 0
--   the author's own delete: all eligible; with an open report: 0;
--     report closed today: 0; closed 8 days ago: all
--   other buckets: old row eligible, young row not
--   Data API: not blocked POST passes; blocked POST and DELETE refused with
--     code account_blocked; blocked GET passes; the server key passes
--   Storage: blocked delete 0 rows, blocked update 0 rows, blocked upload
--     refused; not blocked update 1 row, delete 1 row
BEGIN;

DO $t$
DECLARE
  out text := '';
  v_admin uuid; v_post uuid; v_author uuid; v_other uuid; v_paths int; v_td uuid; v_n int; v_path text;
  d jsonb;
BEGIN
  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT up.id, up.author_id INTO v_post, v_author
    FROM user_posts up
   WHERE up.deleted_at IS NULL AND (SELECT count(*) FROM user_post_media_paths(up.images)) > 0
     AND up.author_id <> v_admin
   ORDER BY up.created_at DESC LIMIT 1;
  SELECT count(*), min(x) INTO v_paths, v_path FROM user_post_media_paths((SELECT images FROM user_posts WHERE id = v_post)) x;
  SELECT p.id INTO v_other FROM profiles p WHERE p.id NOT IN (v_author, v_admin) LIMIT 1;
  DELETE FROM storage_cleanup_queue WHERE bucket_id = 'user-posts' AND object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post);
  out := out || format('post found:%s paths:%s | exec eligible anon:%s auth:%s service:%s | pre_request:%s | ',
    v_post IS NOT NULL, v_paths,
    has_function_privilege('anon', 'public.storage_cleanup_eligible(interval,integer,integer)', 'execute'),
    has_function_privilege('authenticated', 'public.storage_cleanup_eligible(interval,integer,integer)', 'execute'),
    has_function_privilege('service_role', 'public.storage_cleanup_eligible(interval,integer,integer)', 'execute'),
    (SELECT s.setconfig::text FROM pg_db_role_setting s WHERE s.setrole = 'authenticator'::regrole AND s.setconfig::text LIKE '%pre_request%' LIMIT 1));

  -- 1. admin takedown: photos queued, but held
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  d := admin_takedown_content('post', v_post);
  v_td := (d->>'takedown_id')::uuid;
  UPDATE storage_cleanup_queue SET queued_at = now() - interval '8 days' WHERE bucket_id = 'user-posts' AND object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  out := out || format('takedown queued:%s eligible while it can be undone:%s | ', v_n,
    (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post)));

  -- 2. past the 30 days: eligible
  UPDATE content_takedowns SET created_at = created_at - interval '31 days' WHERE id = v_td;
  out := out || format('eligible after 31 days:%s | ', (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post)));
  UPDATE content_takedowns SET created_at = created_at + interval '31 days' WHERE id = v_td;

  -- 3. restore: queue rows gone, post live
  d := admin_restore_content(v_td);
  out := out || format('restore:%s live:%s queue rows left:%s | ', d->>'success', (SELECT deleted_at IS NULL FROM user_posts WHERE id = v_post),
    (SELECT count(*) FROM storage_cleanup_queue q WHERE q.processed_at IS NULL AND q.object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post)));

  -- 4. a stale queue row for a live post is never eligible
  INSERT INTO storage_cleanup_queue (bucket_id, object_path, reason, queued_at) VALUES ('user-posts', v_path, 'proof stale', now() - interval '9 days');
  out := out || format('stale row for a live post eligible:%s | ', (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path = v_path));
  DELETE FROM storage_cleanup_queue WHERE object_path = v_path AND reason = 'proof stale';

  -- 5. the author deletes their own post: eligible after 7 days; an open report holds it
  UPDATE user_posts SET deleted_at = now() WHERE id = v_post;
  UPDATE storage_cleanup_queue SET queued_at = now() - interval '8 days' WHERE bucket_id = 'user-posts' AND object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post);
  out := out || format('own delete eligible:%s | ', (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post)));
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, category, reason, status) VALUES (v_other, v_author, 'post', v_post, 'other', 'proof', 'pending');
  out := out || format('with an open report eligible:%s | ', (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post)));
  UPDATE user_reports SET status = 'dismissed', reviewed_at = now() WHERE content_id = v_post AND reason = 'proof';
  out := out || format('report closed today eligible:%s | ', (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post)));
  UPDATE user_reports SET reviewed_at = now() - interval '8 days' WHERE content_id = v_post AND reason = 'proof';
  out := out || format('report closed 8 days ago eligible:%s | ', (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path IN (SELECT user_post_media_paths(images) FROM user_posts WHERE id = v_post)));

  -- 6. other buckets pass as before; young rows do not
  INSERT INTO storage_cleanup_queue (bucket_id, object_path, reason, queued_at) VALUES ('avatars', 'proof/old.jpg', 'proof', now() - interval '8 days'), ('avatars', 'proof/young.jpg', 'proof', now() - interval '2 days');
  out := out || format('avatar old eligible:%s young:%s | ', (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path = 'proof/old.jpg'), (SELECT count(*) FROM storage_cleanup_eligible() e WHERE e.object_path = 'proof/young.jpg'));

  -- 7. a blocked account cannot write through the Data API
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_author, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.method', 'POST', true);
  BEGIN PERFORM refuse_blocked_account_writes(); out := out || 'not blocked POST passes | ';
  EXCEPTION WHEN OTHERS THEN out := out || 'NOT BLOCKED REFUSED: ' || SQLERRM || ' | '; END;
  UPDATE profiles SET is_blocked = true WHERE id = v_author;
  BEGIN PERFORM refuse_blocked_account_writes(); out := out || 'BLOCKED POST PASSED | ';
  EXCEPTION WHEN OTHERS THEN out := out || format('blocked POST refused (%s %s) | ', SQLSTATE, left(SQLERRM, 70)); END;
  PERFORM set_config('request.method', 'DELETE', true);
  BEGIN PERFORM refuse_blocked_account_writes(); out := out || 'BLOCKED DELETE PASSED | ';
  EXCEPTION WHEN OTHERS THEN out := out || 'blocked DELETE refused | '; END;
  PERFORM set_config('request.method', 'GET', true);
  BEGIN PERFORM refuse_blocked_account_writes(); out := out || 'blocked GET passes | ';
  EXCEPTION WHEN OTHERS THEN out := out || 'BLOCKED GET REFUSED | '; END;
  PERFORM set_config('request.method', 'POST', true);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  BEGIN PERFORM refuse_blocked_account_writes(); out := out || 'server key POST passes | ';
  EXCEPTION WHEN OTHERS THEN out := out || 'SERVER KEY REFUSED | '; END;

  -- 8. Storage: a blocked account's delete, change and upload reach no file;
  --    the same delete, not blocked, removes its own file. Storage's own
  --    statement trigger refuses every direct delete unless this setting is
  --    on, so it is turned on for this transaction only (all rolled back).
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_author, 'role', 'authenticated')::text, true);
  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'user-posts' AND o.name = v_path) THEN
    SET LOCAL ROLE authenticated;
    BEGIN
      DELETE FROM storage.objects o WHERE o.bucket_id = 'user-posts' AND o.name = v_path;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      out := out || format('blocked storage delete rows:%s | ', v_n);
    EXCEPTION WHEN OTHERS THEN out := out || 'BLOCKED STORAGE DELETE REACHED THE FILE: ' || left(SQLERRM, 60) || ' | '; END;
    BEGIN
      UPDATE storage.objects o SET metadata = o.metadata WHERE o.bucket_id = 'user-posts' AND o.name = v_path;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      out := out || format('blocked storage update rows:%s | ', v_n);
    EXCEPTION WHEN OTHERS THEN out := out || 'blocked storage update error: ' || left(SQLERRM, 60) || ' | '; END;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('user-posts', v_author::text || '/proof-blocked.jpg', v_author);
      out := out || 'BLOCKED UPLOAD PASSED | ';
    EXCEPTION WHEN OTHERS THEN out := out || format('blocked upload refused (%s) | ', left(SQLERRM, 60)); END;
    RESET ROLE;
    UPDATE profiles SET is_blocked = false WHERE id = v_author;
    SET LOCAL ROLE authenticated;
    BEGIN
      UPDATE storage.objects o SET metadata = o.metadata WHERE o.bucket_id = 'user-posts' AND o.name = v_path;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      out := out || format('not blocked storage update rows:%s | ', v_n);
    EXCEPTION WHEN OTHERS THEN out := out || 'not blocked storage update error: ' || left(SQLERRM, 60) || ' | '; END;
    BEGIN
      DELETE FROM storage.objects o WHERE o.bucket_id = 'user-posts' AND o.name = v_path;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      out := out || format('not blocked storage delete rows:%s | ', v_n);
    EXCEPTION WHEN OTHERS THEN out := out || format('NOT BLOCKED STORAGE DELETE FAILED (%s) | ', left(SQLERRM, 50)); END;
    RESET ROLE;
  ELSE
    out := out || 'no stored file for this post to test storage | ';
  END IF;

  RAISE EXCEPTION 'PROOF (rolled back): %', out;
END $t$;
