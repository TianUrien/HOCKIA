-- Probe: Objetivos (admin_get_goals). Run against staging after 20270101100000.
-- Everything is rolled back. Turns the staging test club 38965930 and player
-- 48111dbd into non-test rows inside the transaction only.
-- Expected: admin read ok, four blocks; member and signed out refused; the
-- latest month with 30 cases or more equals Hoy's headline; two publications
-- in one month count as one month, in two months as "twice"; a blocked
-- publisher and a removed opportunity are not counted.
BEGIN;
DO $t$
DECLARE
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_admin text := jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  r text := ''; j jsonb; k jsonb; t jsonb; ids uuid[]; n0 int; o0 int;
BEGIN
  UPDATE profiles SET is_test_account = false WHERE id IN (v_club, v_player);
  -- The club starts with nothing published.
  UPDATE opportunities SET published_at = NULL WHERE club_id = v_club;
  DELETE FROM opportunity_first_publications f USING opportunities o WHERE o.id = f.opportunity_id AND o.club_id = v_club;
  PERFORM set_config('request.jwt.claims', v_admin, true);
  j := public.admin_get_goals(); t := public.admin_get_today();
  r := r || 'blocks=' || (SELECT count(*) FROM jsonb_each(j) e WHERE e.key IN ('path','answers','return','publishers') AND e.value <> 'null'::jsonb) || '; ';
  IF t->'return'->>'month' IS NULL THEN r := r || 'headline: no month with 30 cases on staging, not compared; ';
  ELSE
    SELECT e INTO k FROM jsonb_array_elements(j->'return') e WHERE e->>'month' = t->'return'->>'month';
    IF k IS NULL OR k->>'cases' <> t->'return'->>'measurable' OR k->>'hits' <> t->'return'->>'returned' THEN RAISE EXCEPTION 'FAIL: week 4 differs from Hoy: % %', k, t->'return'; END IF;
    r := r || 'headline equals Hoy; ';
  END IF;
  IF j->'path'->>'signed' <> t->'signings'->>'confirmed' THEN RAISE EXCEPTION 'FAIL: signings differ from Hoy'; END IF;

  n0 := (j->'publishers'->>'twice')::int; o0 := (j->'publishers'->>'once')::int;
  SELECT array_agg(id) INTO ids FROM (SELECT id FROM opportunities WHERE club_id = v_club AND status IN ('open','closed') AND taken_down_at IS NULL ORDER BY id LIMIT 2) x;
  IF array_length(ids, 1) <> 2 THEN RAISE EXCEPTION 'PROBE needs two opportunities of the test club'; END IF;
  UPDATE opportunities SET published_at = date_trunc('month', now()) WHERE id = ANY (ids);
  j := public.admin_get_goals();
  IF (j->'publishers'->>'once')::int <> o0 + 1 OR (j->'publishers'->>'twice')::int <> n0 THEN RAISE EXCEPTION 'FAIL: same month twice'; END IF;
  -- First published 40 days ago and reopened this month: the first date counts.
  DELETE FROM opportunity_first_publications WHERE opportunity_id = ids[2];
  INSERT INTO opportunity_first_publications (opportunity_id, first_published_at) VALUES (ids[2], date_trunc('month', now()) - interval '40 days');
  j := public.admin_get_goals();
  IF (j->'publishers'->>'once')::int <> o0 OR (j->'publishers'->>'twice')::int <> n0 + 1 THEN RAISE EXCEPTION 'FAIL: two months'; END IF;
  -- Only the removal function may set the mark: the guard is off inside this transaction.
  ALTER TABLE opportunities DISABLE TRIGGER USER;
  UPDATE opportunities SET taken_down_at = now() WHERE id = ids[2];
  j := public.admin_get_goals();
  IF (j->'publishers'->>'twice')::int <> n0 OR (j->'publishers'->>'once')::int <> o0 + 1 THEN RAISE EXCEPTION 'FAIL: removed opportunity counted'; END IF;
  UPDATE opportunities SET taken_down_at = NULL WHERE id = ids[2];
  ALTER TABLE opportunities ENABLE TRIGGER USER;
  UPDATE profiles SET is_blocked = true WHERE id = v_club;
  j := public.admin_get_goals();
  IF (j->'publishers'->>'twice')::int <> n0 OR (j->'publishers'->>'once')::int <> o0 THEN RAISE EXCEPTION 'FAIL: blocked publisher counted'; END IF;
  r := r || 'publishers ok; ';

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.admin_get_goals(); RAISE EXCEPTION 'FAIL member accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; r := r || 'member refused; '; END;
  IF has_function_privilege('anon', 'public.admin_get_goals()', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL signed out may call it'; END IF;
  r := r || 'signed out refused; ';
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
