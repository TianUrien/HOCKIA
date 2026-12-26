-- Probe: Oportunidades (admin_get_opportunities_summary). Run against staging
-- after 20270106100000. Everything is rolled back. Turns the staging test club
-- 38965930 and player 48111dbd into non-test rows inside the transaction only.
-- Expected: five blocks; the shared numbers equal Hoy and Género y posición;
-- an application sent now makes the club wait for one more and an answer takes
-- it away; a blocked club leaves the list but stays in the total; member and
-- signed out refused; no email, phone or applicant name in the answer.
BEGIN;
DO $t$
DECLARE
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_admin text := jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  r text := ''; j jsonb; t jsonb; g jsonb; k jsonb; v_app uuid; n0 int; total0 int;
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
