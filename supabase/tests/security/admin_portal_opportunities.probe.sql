-- Probe: Oportunidades (admin_get_opportunities_summary). Run against staging
-- after 20270107100000 (it compares with Uso). Everything is rolled back. Turns the staging test club
-- 38965930 and player 48111dbd into non-test rows inside the transaction only.
-- Expected: five blocks; the first step counts the members Uso counts; the shared numbers equal Hoy and Género y posición;
-- an application sent now makes the club wait for one more and an answer takes
-- it away; a blocked club leaves the list but stays in the total; member and
-- signed out refused; no email, phone or applicant name in the answer.
BEGIN;
DO $t$
DECLARE
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_coach constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';
  v_today date := (timezone('utc', now()))::date;
  v_admin text := jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  r text := ''; j jsonb; t jsonb; g jsonb; k jsonb; v_app uuid; n0 int; total0 int; o0 int; x0 int;
BEGIN
  UPDATE profiles SET is_test_account = false WHERE id IN (v_club, v_player);
  PERFORM set_config('request.jwt.claims', v_admin, true);
  j := public.admin_get_opportunities_summary(); t := public.admin_get_today(); g := public.admin_get_users_gender();
  IF (SELECT count(*) FROM jsonb_each(j) e WHERE e.key IN ('open','path','waiting','supply','push') AND e.value <> 'null'::jsonb) <> 5 THEN RAISE EXCEPTION 'FAIL: a block is null: %', j; END IF;
  IF j->'open'->>'roles' <> t->'numbers'->>'open_opportunities' THEN RAISE EXCEPTION 'FAIL: open differs from Hoy'; END IF;
  IF j->'path'->>'applied' <> t->'answers'->>'applicants_30d' THEN RAISE EXCEPTION 'FAIL: applicants differ from Hoy'; END IF;
  IF (j->'path'->>'applied')::int - (j->'path'->>'answered')::int <> (t->'answers'->>'applicants_30d_unanswered')::int THEN RAISE EXCEPTION 'FAIL: unanswered differ from Hoy'; END IF;
  IF j->'waiting'->>'total' <> t->'answers'->>'waiting' THEN RAISE EXCEPTION 'FAIL: waiting differs from Hoy'; END IF;
  IF (j->'push'->'on'->>'sent')::int + (j->'push'->'off'->>'sent')::int <> (t->'answers'->>'sent')::int
    OR (j->'push'->'on'->>'answered')::int + (j->'push'->'off'->>'answered')::int <> (t->'answers'->>'answered')::int THEN RAISE EXCEPTION 'FAIL: answers differ from Hoy'; END IF;
  IF j->'supply'->>'roles' <> g->>'roles' OR j->'supply'->>'applications' <> g->>'applications' THEN RAISE EXCEPTION 'FAIL: supply differs from Genero'; END IF;
  IF (SELECT sum((e->>'roles')::int) FROM jsonb_array_elements(j->'supply'->'groups') e) <> (j->'supply'->>'roles')::int THEN RAISE EXCEPTION 'FAIL: a group is missing'; END IF;
  r := r || 'same numbers as the other pages; ';
  IF jsonb_typeof(j->'path_before') = 'null' OR jsonb_typeof(j->'answers_before') = 'null' THEN RAISE EXCEPTION 'FAIL: no month before'; END IF;
  FOREACH k IN ARRAY ARRAY[j->'path', j->'path_before'] LOOP
    IF NOT ((k->>'opened')::int >= (k->>'viewed')::int AND (k->>'viewed')::int >= (k->>'applied')::int AND (k->>'applied')::int >= (k->>'answered')::int) THEN RAISE EXCEPTION 'FAIL: a step is larger than the one before %', k; END IF;
  END LOOP;
  r := r || 'steps ok; ';

  -- The first step is the members Uso counts: players and coaches who opened
  -- Hockia (or viewed or applied without a recorded visit).
  SELECT count(*) INTO n0 FROM (
    SELECT d.user_id FROM user_engagement_daily d JOIN admin_base_members() m ON m.id = d.user_id WHERE d.date >= v_today - 30 AND d.date < v_today AND m.role IN ('player', 'coach')
    UNION SELECT e.user_id FROM events e JOIN admin_base_members() m ON m.id = e.user_id WHERE e.event_name = 'vacancy_view' AND e.created_at >= v_today - 30 AND e.created_at < v_today AND m.role IN ('player', 'coach')
    UNION SELECT a.applicant_id FROM admin_base_applications() a WHERE a.applied_at >= v_today - 30 AND a.applied_at < v_today) x;
  IF (j->'path'->>'opened')::int <> n0 THEN RAISE EXCEPTION 'FAIL: opened %, members %', j->'path'->>'opened', n0; END IF;
  -- A coach who only opened Hockia counts on both pages; blocked, or without
  -- finishing sign-up, on neither.
  DELETE FROM opportunity_applications WHERE applicant_id = v_coach;
  UPDATE profiles SET is_test_account = false, is_blocked = true WHERE id = v_coach;
  INSERT INTO user_engagement_daily (user_id, date) VALUES (v_coach, v_today - 1) ON CONFLICT DO NOTHING;
  o0 := (public.admin_get_opportunities_summary()->'path'->>'opened')::int; x0 := (public.admin_get_usage_summary()->'doing'->>'opened')::int;
  UPDATE profiles SET is_blocked = false WHERE id = v_coach;
  IF (public.admin_get_opportunities_summary()->'path'->>'opened')::int <> o0 + 1 OR (public.admin_get_usage_summary()->'doing'->>'opened')::int <> x0 + 1 THEN RAISE EXCEPTION 'FAIL: the coach should count on both'; END IF;
  UPDATE profiles SET onboarding_completed = false WHERE id = v_coach;
  IF (public.admin_get_opportunities_summary()->'path'->>'opened')::int <> o0 OR (public.admin_get_usage_summary()->'doing'->>'opened')::int <> x0 THEN RAISE EXCEPTION 'FAIL: sign-up not finished, and counted'; END IF;
  UPDATE profiles SET is_test_account = true, onboarding_completed = true WHERE id = v_coach;
  j := public.admin_get_opportunities_summary();
  r := r || 'same members as Uso; ';

  -- One open application of the test player to the test club, made to wait.
  SELECT a.id INTO v_app FROM opportunity_applications a JOIN opportunities o ON o.id = a.opportunity_id
   WHERE o.club_id = v_club AND a.applicant_id = v_player AND o.status = 'open' AND o.taken_down_at IS NULL LIMIT 1;
  IF v_app IS NULL THEN r := r || 'no application of the test player: waiting not tried; ';
  ELSE
    ALTER TABLE opportunity_applications DISABLE TRIGGER USER;
    UPDATE opportunity_applications SET status = 'withdrawn' WHERE id = v_app;
    j := public.admin_get_opportunities_summary();
    n0 := coalesce((SELECT (e->>'waiting')::int FROM jsonb_array_elements(j->'waiting'->'rows') e WHERE e->>'id' = v_club::text), 0); total0 := (j->'waiting'->>'total')::int;
    DELETE FROM application_status_history WHERE application_id = v_app;
    UPDATE opportunity_applications SET status = 'pending', applied_at = now() WHERE id = v_app;
    j := public.admin_get_opportunities_summary();
    SELECT e INTO k FROM jsonb_array_elements(j->'waiting'->'rows') e WHERE e->>'id' = v_club::text;
    IF coalesce((k->>'waiting')::int, 0) <> n0 + 1 OR (j->'waiting'->>'total')::int <> total0 + 1 THEN RAISE EXCEPTION 'FAIL: one more waiting, got % after %', k, n0; END IF;
    UPDATE profiles SET is_blocked = true WHERE id = v_club;
    j := public.admin_get_opportunities_summary();
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(j->'waiting'->'rows') e WHERE e->>'id' = v_club::text) OR (j->'waiting'->>'total')::int <> total0 + 1 THEN RAISE EXCEPTION 'FAIL: blocked club'; END IF;
    UPDATE profiles SET is_blocked = false WHERE id = v_club;
    ALTER TABLE opportunity_applications ENABLE TRIGGER USER;
    r := r || 'waiting ok; ';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(j->'waiting'->'rows') e, jsonb_object_keys(e) key WHERE key NOT IN ('id','name','waiting','oldest_at','expires_at','last_visit','push')) OR j::text ~ '@' THEN RAISE EXCEPTION 'FAIL: more than the page needs'; END IF;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.admin_get_opportunities_summary(); RAISE EXCEPTION 'FAIL member accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; r := r || 'member refused; '; END;
  IF has_function_privilege('anon', 'public.admin_get_opportunities_summary()', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL signed out may call it'; END IF;
  r := r || 'signed out refused; ';
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
