-- Probe for admin_get_usage_summary (Uso). Staging only; always rolls back.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $t$
DECLARE
  v_admin text := jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b'; v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_today date := (timezone('utc', now()))::date;
  j jsonb; j2 jsonb; k text; e jsonb; r text := ''; n int;
BEGIN
  -- Staging has only test accounts: two of them count here.
  UPDATE profiles SET is_test_account = false WHERE id IN (v_club, v_player);
  PERFORM set_config('request.jwt.claims', v_admin, true);
  j := public.admin_get_usage_summary();
  FOREACH k IN ARRAY ARRAY['return', 'weeks', 'chats', 'doing', 'doing_before', 'push', 'ai', 'deleted'] LOOP
    IF jsonb_typeof(j->k) = 'null' THEN RAISE EXCEPTION 'FAIL: % could not be calculated', k; END IF;
  END LOOP;
  r := r || 'every block calculated; ';

  -- A row is part of its base, in both windows.
  FOREACH k IN ARRAY ARRAY['opportunities', 'profiles', 'ai', 'applied', 'messages', 'friends', 'posts'] LOOP
    IF (j->'doing'->>k)::int > (j->'doing'->>'opened')::int OR coalesce((j->'doing_before'->>k)::int, 0) > (j->'doing_before'->>'opened')::int THEN RAISE EXCEPTION 'FAIL: % above its base', k; END IF;
  END LOOP;
  IF (j->'doing'->>'applied')::int > (j->'doing'->>'opportunities')::int THEN RAISE EXCEPTION 'FAIL: more applied than looked'; END IF;
  IF (j->'doing'->>'opened')::int = 0 THEN RAISE EXCEPTION 'FAIL: nobody counted, the test proves nothing'; END IF;
  IF jsonb_array_length(j->'weeks') <> 7 OR jsonb_array_length(j->'return') > 6 THEN RAISE EXCEPTION 'FAIL: blocks'; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(j->'weeks') x LOOP IF (e->>'opened')::int > (e->>'members')::int THEN RAISE EXCEPTION 'FAIL: week'; END IF; END LOOP;
  FOR e IN SELECT x FROM jsonb_array_elements(j->'return') x LOOP IF (e->>'back')::int > (e->>'base')::int OR (e->>'back_before')::int > (e->>'base_before')::int THEN RAISE EXCEPTION 'FAIL: return'; END IF; END LOOP;
  IF (SELECT coalesce(sum((x->>'n')::int), 0) FROM jsonb_array_elements(j->'deleted'->'reasons') x) <> (j->'deleted'->>'total')::int THEN RAISE EXCEPTION 'FAIL: reasons'; END IF;
  r := r || 'parts fit their base; ';

  -- No history is null, not 0.
  IF jsonb_typeof(j->'push'->'before') <> 'null' THEN RAISE EXCEPTION 'FAIL: push history'; END IF;
  IF v_today - 60 < date '2026-11-21' AND (jsonb_typeof(j->'doing_before'->'ai') <> 'null' OR jsonb_typeof(j->'ai'->'before') <> 'null') THEN RAISE EXCEPTION 'FAIL: ai history'; END IF;
  IF v_today - 60 < date '2026-12-12' AND jsonb_typeof(j->'deleted'->'before') <> 'null' THEN RAISE EXCEPTION 'FAIL: deletion history'; END IF;
  r := r || 'no history is null; ';

  -- The open day never counts; yesterday does; a test account never does.
  INSERT INTO account_deletion_feedback (reason, account_age_days, created_at) VALUES ('privacy', 0, v_today), ('privacy', 0, v_today - interval '1 hour');
  INSERT INTO account_deletion_feedback (reason, account_age_days, created_at, is_test_account) VALUES ('privacy', 0, v_today - interval '1 hour', true);
  j2 := public.admin_get_usage_summary(); n := (j2->'deleted'->>'total')::int - (j->'deleted'->>'total')::int;
  IF n <> 1 OR (j2->'deleted'->>'same_day')::int - (j->'deleted'->>'same_day')::int <> 1 THEN RAISE EXCEPTION 'FAIL: window, % more', n; END IF;
  r := r || 'window ok; ';
  r := r || (j->'doing')::text || ' ' || (j->'chats')::text || ' ' || (j->'push')::text || '; ';
  IF j::text ~ '@' THEN RAISE EXCEPTION 'FAIL: an address'; END IF;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.admin_get_usage_summary(); RAISE EXCEPTION 'FAIL member accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; r := r || 'member refused; '; END;
  IF has_function_privilege('anon', 'public.admin_get_usage_summary()', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL signed out may call it'; END IF;
  RAISE EXCEPTION 'PROBE RESULTS: %signed out refused', r;
END $t$;
ROLLBACK;
