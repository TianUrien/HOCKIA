-- Probe for 20261202180000: a member writes and reads only their own Hockia AI
-- ratings, anon reads nothing, the table rejects bad rows, and only a platform
-- admin gets the report.
-- Run on STAGING only (fixture ids are the E2E accounts there) via execute_sql.
-- Identities are switched with SET LOCAL ROLE authenticated|anon + request.jwt.claims.
-- Everything happens in one transaction that the final RAISE rolls back.

DO $probe$
DECLARE
  c_club   constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';  -- E2E club
  c_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';  -- E2E player
  v_n int; v_j jsonb; v_out text := '';
BEGIN
  -- A1 the player rates an answer down
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_player, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO hockia_ai_feedback (user_id, message_id, rating, reason, comment, question, answer, answer_kind, language)
  VALUES (c_player, 'probe-1', 'down', 'wrong', 'probe note', 'probe question', 'probe answer', 'results', 'en');
  SELECT count(*) INTO v_n FROM hockia_ai_feedback WHERE message_id = 'probe-1';
  v_out := v_out || E'\n' || format('%s A1 member saves and reads own rating → %s row(s)', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);

  -- A2 rating the same answer again replaces the row (upsert on user + message)
  INSERT INTO hockia_ai_feedback (user_id, message_id, rating) VALUES (c_player, 'probe-1', 'up')
  ON CONFLICT (user_id, message_id) DO UPDATE SET rating = EXCLUDED.rating, reason = NULL, comment = NULL;
  SELECT count(*) INTO v_n FROM hockia_ai_feedback WHERE message_id = 'probe-1' AND rating = 'up';
  v_out := v_out || E'\n' || format('%s A2 rating again replaces the row → %s up row(s)', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);

  -- A3 a member cannot write a rating as someone else
  BEGIN
    INSERT INTO hockia_ai_feedback (user_id, message_id, rating) VALUES (c_club, 'probe-2', 'up');
    v_out := v_out || E'\nFAIL A3 member wrote a rating as another member';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('PASS A3 cannot write as another member → %s', left(sqlerrm, 60));
  END;

  -- A4 a thumbs up cannot carry a reason; an unknown reason is rejected
  BEGIN
    INSERT INTO hockia_ai_feedback (user_id, message_id, rating, reason) VALUES (c_player, 'probe-3', 'up', 'wrong');
    v_out := v_out || E'\nFAIL A4 thumbs up saved with a reason';
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || E'\nPASS A4 thumbs up with a reason is rejected';
  END;
  BEGIN
    INSERT INTO hockia_ai_feedback (user_id, message_id, rating, reason) VALUES (c_player, 'probe-4', 'down', 'made_up');
    v_out := v_out || E'\nFAIL A5 unknown reason saved';
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || E'\nPASS A5 unknown reason is rejected';
  END;

  -- A6 the non-admin member cannot read the report
  BEGIN
    PERFORM admin_get_hockia_ai_feedback(30, NULL, 50, 0, false);
    v_out := v_out || E'\nFAIL A6 member read the admin report';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s A6 member cannot read the report → %s', CASE WHEN sqlerrm = 'Unauthorized' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 60));
  END;
  EXECUTE 'RESET ROLE';

  -- B1 another member sees nothing and cannot delete it
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM hockia_ai_feedback WHERE message_id = 'probe-1';
  v_out := v_out || E'\n' || format('%s B1 another member reads → %s row(s)', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);
  DELETE FROM hockia_ai_feedback WHERE message_id = 'probe-1';
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO v_n FROM hockia_ai_feedback WHERE message_id = 'probe-1';
  v_out := v_out || E'\n' || format('%s B2 another member cannot delete it → %s row(s) left', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);

  -- B3 anon has no access at all
  PERFORM set_config('request.jwt.claims', '', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    SELECT count(*) INTO v_n FROM hockia_ai_feedback;
    v_out := v_out || E'\n' || format('%s B3 anon reads → %s row(s)', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || E'\nPASS B3 anon has no access to the table';
  END;
  BEGIN
    PERFORM admin_get_hockia_ai_feedback();
    v_out := v_out || E'\nFAIL B4 anon ran the admin report';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('PASS B4 anon cannot run the report → %s', left(sqlerrm, 60));
  END;
  EXECUTE 'RESET ROLE';

  -- C1 a platform admin gets the report, with the probe row counted
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_j := admin_get_hockia_ai_feedback(30, NULL, 50, 0, false);
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || format('%s C1 admin report → total %s, up %s, rows %s, keys %s',
    CASE WHEN (v_j->'summary'->>'up')::int >= 1 AND jsonb_array_length(v_j->'rows') >= 1 AND v_j ? 'by_reason' AND v_j ? 'daily' THEN 'PASS' ELSE 'FAIL' END,
    v_j->'summary'->>'total', v_j->'summary'->>'up', jsonb_array_length(v_j->'rows'), (SELECT string_agg(k, ',') FROM jsonb_object_keys(v_j) k));

  -- C2 the rating filter narrows the rows only
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_j := admin_get_hockia_ai_feedback(30, 'down', 50, 0, false);
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || format('%s C2 down filter → %s row(s) not rated down, summary total still %s',
    CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'rows') r WHERE r->>'rating' <> 'down') AND (v_j->'summary'->>'total')::int >= 1 THEN 'PASS' ELSE 'FAIL' END,
    (SELECT count(*) FROM jsonb_array_elements(v_j->'rows') r WHERE r->>'rating' <> 'down'), v_j->'summary'->>'total');

  RAISE EXCEPTION E'PROBE RESULT (rolled back):%', v_out;
END
$probe$;
