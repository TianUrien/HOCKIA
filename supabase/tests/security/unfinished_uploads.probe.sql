-- Probe: a video whose file never arrived is removed after two days, and
-- nothing else is (20270110100000). Run against staging after the migration.
-- Rolled back. Expected: "unfinished uploads: all ok".
BEGIN;
DO $t$
DECLARE
  fn text; v_t text := 'public.unfinished_uploads'; v_owner uuid; v_admin uuid; v_old uuid; v_new uuid; v_ready uuid; v_proc uuid; v_err uuid; v_rep uuid; v_before int; v_after int; v_id uuid;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('upload_never_arrived', 'unfinished_uploads_due', 'remove_unfinished_upload') LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: % can be run by members', fn; END IF;
  END LOOP;
  IF has_table_privilege('anon', v_t, 'select') OR has_table_privilege('authenticated', v_t, 'select') OR has_table_privilege('service_role', v_t, 'insert') THEN RAISE EXCEPTION 'FAIL: grants on %', v_t; END IF;

  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT p.id INTO v_owner FROM profiles p WHERE p.role = 'player' AND p.id <> v_admin LIMIT 1;
  INSERT INTO player_videos (user_id, kind, title, provider, cf_uid, status, created_at) VALUES (v_owner, 'highlight', 'probe', 'cloudflare', repeat('a', 32), 'pending_upload', now() - interval '49 hours') RETURNING id INTO v_old;
  INSERT INTO player_videos (user_id, kind, title, provider, cf_uid, status, created_at) VALUES (v_owner, 'highlight', 'probe', 'cloudflare', repeat('b', 32), 'pending_upload', now() - interval '47 hours') RETURNING id INTO v_new;
  INSERT INTO player_videos (user_id, kind, title, provider, cf_uid, status, created_at) VALUES (v_owner, 'highlight', 'probe', 'cloudflare', repeat('c', 32), 'ready', now() - interval '9 days') RETURNING id INTO v_ready;
  INSERT INTO player_videos (user_id, kind, title, provider, cf_uid, status, created_at) VALUES (v_owner, 'highlight', 'probe', 'cloudflare', repeat('d', 32), 'processing', now() - interval '9 days') RETURNING id INTO v_proc;
  INSERT INTO player_videos (user_id, kind, title, provider, cf_uid, status, created_at) VALUES (v_owner, 'highlight', 'probe', 'cloudflare', repeat('e', 32), 'errored', now() - interval '9 days') RETURNING id INTO v_err;
  INSERT INTO player_videos (user_id, kind, title, provider, cf_uid, status, created_at) VALUES (v_owner, 'highlight', 'probe', 'cloudflare', repeat('f', 32), 'pending_upload', now() - interval '9 days') RETURNING id INTO v_rep;
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category) VALUES (v_admin, v_owner, 'video', v_rep, 'probe', 'inappropriate_content');

  IF (SELECT array_agg(v.id) FROM player_videos v WHERE v.title = 'probe' AND v.user_id = v_owner AND upload_never_arrived(v)) IS DISTINCT FROM ARRAY[v_old] THEN RAISE EXCEPTION 'FAIL: the rule picked something else'; END IF;
  IF (SELECT count(*) FROM unfinished_uploads_due(1)) <> 1 OR (SELECT count(*) FROM unfinished_uploads_due(0)) <> 0 THEN RAISE EXCEPTION 'FAIL: the limit'; END IF;
  FOREACH v_id IN ARRAY ARRAY[v_new, v_ready, v_proc, v_err, v_rep] LOOP
    IF remove_unfinished_upload(v_id) THEN RAISE EXCEPTION 'FAIL: removed one that has to stay'; END IF;
    IF NOT EXISTS (SELECT 1 FROM player_videos WHERE id = v_id) THEN RAISE EXCEPTION 'FAIL: one that has to stay is gone'; END IF;
  END LOOP;
  SELECT coalesce(sum(uploads), 0) INTO v_before FROM unfinished_uploads;
  IF NOT remove_unfinished_upload(v_old) THEN RAISE EXCEPTION 'FAIL: not removed'; END IF;
  IF EXISTS (SELECT 1 FROM player_videos WHERE id = v_old) THEN RAISE EXCEPTION 'FAIL: the row is still there'; END IF;
  IF remove_unfinished_upload(v_old) THEN RAISE EXCEPTION 'FAIL: removed twice'; END IF;
  SELECT sum(uploads) INTO v_after FROM unfinished_uploads;
  IF v_after <> v_before + 1 OR NOT EXISTS (SELECT 1 FROM unfinished_uploads WHERE kind = 'highlight' AND day = ((now() - interval '49 hours') AT TIME ZONE 'utc')::date) THEN RAISE EXCEPTION 'FAIL: the count'; END IF;
  RAISE EXCEPTION 'unfinished uploads: all ok';
END;
$t$;
ROLLBACK;
