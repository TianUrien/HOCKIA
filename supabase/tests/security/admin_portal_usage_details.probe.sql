-- Probe for the three pages behind Uso. Staging only; always rolls back.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $t$
DECLARE
  v_admin text := jsonb_build_object('sub', '5d9a95c4-9d23-41ff-984c-5bf13b3655c1', 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b'; v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48'; v_coach constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';
  v_today date := (timezone('utc', now()))::date;
  a jsonb; m jsonb; q jsonb; m2 jsonb; n0 int; k text; e jsonb; c uuid; f text; r text := '';
BEGIN
  UPDATE profiles SET is_test_account = false WHERE id IN (v_club, v_player, v_coach);
  INSERT INTO user_engagement_daily (user_id, date) SELECT v_player, v_today - g FROM generate_series(0, 22) g ON CONFLICT DO NOTHING;
  PERFORM set_config('request.jwt.claims', v_admin, true);
  q := public.admin_get_usage_retention(); a := public.admin_get_usage_active(); m := public.admin_get_usage_messages();
  FOR k, e IN SELECT key, value FROM jsonb_each(q || a || m) LOOP IF jsonb_typeof(e) = 'null' THEN RAISE EXCEPTION 'FAIL: % could not be calculated', k; END IF; END LOOP;
  r := r || 'every block calculated; ';

  FOR e IN SELECT x FROM jsonb_array_elements((q->'roles') || (q->'quarters') || (q->'countries'->'rows')) x LOOP
    IF (e->>'back')::int > (e->>'base')::int OR coalesce((e->>'back_before')::int, 0) > coalesce((e->>'base_before')::int, 0) THEN RAISE EXCEPTION 'FAIL: more back than joined %', e; END IF;
  END LOOP;
  IF (a->'days'->>'d1')::int + (a->'days'->>'d2')::int + (a->'days'->>'d5')::int + (a->'days'->>'d10')::int + (a->'days'->>'d20')::int <> (a->'days'->>'opened')::int THEN RAISE EXCEPTION 'FAIL: buckets'; END IF;
  -- 23 days given, today among them: 22 at least, and today never counts.
  SELECT x INTO e FROM jsonb_array_elements(a->'people') x WHERE x->>'id' = v_player::text;
  IF e IS NULL OR (e->>'days')::int NOT BETWEEN 22 AND 30 THEN RAISE EXCEPTION 'FAIL: the active player: %', e; END IF;
  r := r || 'parts fit; ';

  -- One chat from the coach to the player, answered in time; then the window and own accounts.
  DELETE FROM conversations WHERE (participant_one_id, participant_two_id) IN ((v_coach, v_player), (v_player, v_coach));
  m := public.admin_get_usage_messages();
  INSERT INTO conversations (participant_one_id, participant_two_id, created_at) VALUES (least(v_coach, v_player), greatest(v_coach, v_player), v_today - 10) RETURNING id INTO c;
  INSERT INTO messages (conversation_id, sender_id, content, sent_at) VALUES (c, v_coach, 'probe text', v_today - 10), (c, v_player, 'probe text', v_today - 9);
  UPDATE conversations SET created_at = v_today - 10 WHERE id = c;
  UPDATE messages SET sent_at = CASE WHEN sender_id = v_coach THEN v_today - 10 ELSE v_today - 9 END WHERE conversation_id = c;
  m2 := public.admin_get_usage_messages();
  IF (SELECT coalesce(sum((x->>'answered')::int), 0) FROM jsonb_array_elements(m2->'pairs') x WHERE x->>'from' = 'coach' AND x->>'to' = 'player')
   - (SELECT coalesce(sum((x->>'answered')::int), 0) FROM jsonb_array_elements(m->'pairs') x WHERE x->>'from' = 'coach' AND x->>'to' = 'player') <> 1 THEN RAISE EXCEPTION 'FAIL: the answered chat'; END IF;
  IF (m2::text || a::text) ~ 'probe text|@' THEN RAISE EXCEPTION 'FAIL: message text or an address'; END IF;
  UPDATE conversations SET created_at = v_today - 2 WHERE id = c;
  IF public.admin_get_usage_messages()->'pairs' <> m->'pairs' THEN RAISE EXCEPTION 'FAIL: too recent to judge, and counted'; END IF;
  r := r || 'chats, window and no text ok; ';

  -- People without an answer never exceed the chats, and each opening is one row.
  IF (m->>'silent_people')::int > (SELECT coalesce(sum((x->>'wrote')::int), 0) FROM jsonb_array_elements(m->'wanted') x WHERE (x->>'answered')::int = 0) THEN RAISE EXCEPTION 'FAIL: more people than chats'; END IF;
  SELECT count(*) INTO n0 FROM admin_audit_logs WHERE action = 'open_usage_messages';
  PERFORM public.admin_get_usage_messages(); PERFORM public.admin_get_usage_active(); PERFORM public.admin_get_usage_retention();
  IF (SELECT count(*) FROM admin_audit_logs WHERE action = 'open_usage_messages') <> n0 + 1 OR EXISTS (SELECT 1 FROM admin_audit_logs WHERE action = 'open_usage_messages' AND metadata <> '{}') THEN RAISE EXCEPTION 'FAIL: audit log'; END IF;
  r := r || 'opening written down, without names; ';
  UPDATE auth.users SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"is_admin": true}' WHERE id = v_player;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.admin_get_usage_active()->'people') x WHERE x->>'id' = v_player::text) THEN RAISE EXCEPTION 'FAIL: own account in the list'; END IF;
  r := r || 'own accounts left out; ';

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_club, 'role', 'authenticated')::text, true);
  FOREACH f IN ARRAY ARRAY['admin_get_usage_retention', 'admin_get_usage_active', 'admin_get_usage_messages'] LOOP
    BEGIN EXECUTE format('SELECT public.%I()', f); RAISE EXCEPTION 'FAIL member accepted by %', f;
    EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
    IF has_function_privilege('anon', format('public.%I()', f), 'EXECUTE') THEN RAISE EXCEPTION 'FAIL signed out may call %', f; END IF;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.admin_base_own_accounts()', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL helper exposed'; END IF;
  RAISE EXCEPTION 'PROBE RESULTS: %members and signed out refused', r;
END $t$;
ROLLBACK;
