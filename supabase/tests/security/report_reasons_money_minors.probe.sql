-- Probe: the reasons "Asked for money" and "Someone under 18 is involved".
-- Run against staging after 20270115100000. Everything is rolled back: it ends
-- with an exception that carries the result. Staging test accounts only.
DO $t$
DECLARE
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_admin constant uuid := '5d9a95c4-9d23-41ff-984c-5bf13b3655c1';
  v_member text := jsonb_build_object('sub', v_player, 'role', 'authenticated')::text;
  s jsonb; b jsonb; d jsonb; v_minor uuid; v_money uuid; v_ranks int[];
BEGIN
  IF has_function_privilege('authenticated', 'public.admin_report_rank(text)', 'execute')
     OR has_function_privilege('anon', 'public.admin_report_rank(text)', 'execute')
     OR has_function_privilege('anon', 'public.admin_report_is_serious(text)', 'execute')
     OR has_function_privilege('anon', 'public.admin_get_safety()', 'execute') THEN RAISE EXCEPTION 'FAIL: grants'; END IF;
  DELETE FROM user_reports WHERE reporter_id = v_player AND created_at > now() - interval '24 hours';

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  b := admin_get_safety();

  PERFORM set_config('request.jwt.claims', v_member, true);
  PERFORM report_user(v_club, 'Spam or scam', 'spam');
  v_money := report_user(v_club, 'Asked for money', 'money_request');
  v_minor := report_user(v_club, 'Someone under 18 is involved', 'minor_involved');
  BEGIN PERFORM report_user(v_club, 'x', 'made_up'); RAISE EXCEPTION 'FAIL: unknown reason accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM admin_get_safety(); RAISE EXCEPTION 'FAIL: a member read the page'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  s := admin_get_safety();
  IF (s->'legal'->>'minor_reports')::int <> (b->'legal'->>'minor_reports')::int + 1 THEN RAISE EXCEPTION 'FAIL: total of minors'; END IF;
  IF s->'legal'->'violence_reports' <> b->'legal'->'violence_reports' THEN RAISE EXCEPTION 'FAIL: violence total moved'; END IF;
  IF (s->'reports'->>'pending')::int <> (b->'reports'->>'pending')::int + 3 THEN RAISE EXCEPTION 'FAIL: pending'; END IF;
  SELECT array_agg(admin_report_rank(x.r->>'category') ORDER BY x.o) INTO v_ranks FROM jsonb_array_elements(s->'reports'->'rows') WITH ORDINALITY x(r, o);
  IF v_ranks <> (SELECT array_agg(k ORDER BY k) FROM unnest(v_ranks) k) THEN RAISE EXCEPTION 'FAIL: order %', v_ranks; END IF;
  d := admin_get_report_detail(v_minor);
  IF d->>'serious' <> 'true' OR d->>'category' <> 'minor_involved' THEN RAISE EXCEPTION 'FAIL: minor is not serious'; END IF;
  IF admin_get_report_detail(v_money)->>'serious' <> 'true' THEN RAISE EXCEPTION 'FAIL: money is not serious'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(s) k) <> (SELECT count(*) FROM jsonb_object_keys(b) k) OR s->'watch' = 'null'::jsonb OR s->'legal' = 'null'::jsonb THEN RAISE EXCEPTION 'FAIL: a block is missing'; END IF;
  RAISE EXCEPTION 'OK: both reasons accepted, serious, minors first; ranks %', v_ranks;
END $t$;
