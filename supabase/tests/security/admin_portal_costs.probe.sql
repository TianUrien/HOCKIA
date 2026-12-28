-- Probe for Gastos. Staging only; always rolls back. Every number is made up.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $t$
DECLARE
  v_admin text := jsonb_build_object('sub', '5d9a95c4-9d23-41ff-984c-5bf13b3655c1', 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_member text := jsonb_build_object('sub', '48111dbd-cce7-4ed3-991d-9d46d2959a48', 'role', 'authenticated')::text;
  g jsonb; e jsonb; a uuid; b uuid; l uuid; n0 int; t text; bad text; f text; r text := '';
BEGIN
  DELETE FROM admin_costs WHERE true; DELETE FROM admin_cost_changes WHERE true; DELETE FROM admin_cost_limits WHERE true;
  PERFORM set_config('request.jwt.claims', v_admin, true);
  a := admin_save_cost(NULL, '{"provider":" Uno ","purpose":"x","note":"","amount":"10","period":"month","source":"founder","next_on":null}');
  b := admin_save_cost(NULL, '{"provider":"Dos","purpose":"","note":"","amount":"120","period":"year","source":"invoice","next_on":"2027-06-01"}');
  PERFORM admin_save_cost(NULL, '{"provider":"Tres","purpose":"","note":"","amount":"77","period":"free","source":"founder","next_on":"2027-06-01"}');
  g := admin_get_costs();
  IF g->'moves' <> 'null'::jsonb OR g->'confirmed_on' <> 'null'::jsonb OR g->>'active' IS NULL OR g->'emails' = 'null'::jsonb THEN RAISE EXCEPTION 'FAIL: first month: %', g; END IF;
  SELECT x INTO e FROM jsonb_array_elements(g->'costs') x WHERE x->>'provider' = 'Tres';
  IF (e->>'amount')::numeric <> 0 OR e->>'next_on' IS NOT NULL THEN RAISE EXCEPTION 'FAIL: free: %', e; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(g->'costs') x WHERE x->>'provider' = 'Uno') THEN RAISE EXCEPTION 'FAIL: spaces'; END IF;
  r := r || 'added; ';

  -- As if all that had been last month; then one goes up twice, one leaves, one comes.
  UPDATE admin_cost_changes SET changed_at = date_trunc('month', now()) - interval '3 days' WHERE true;
  SELECT count(*) INTO n0 FROM admin_cost_changes;
  PERFORM admin_save_cost(a, '{"provider":"Uno","purpose":"x","note":"","amount":"10.00","period":"month","source":"founder","next_on":null}');
  IF (SELECT count(*) FROM admin_cost_changes) <> n0 THEN RAISE EXCEPTION 'FAIL: saved without a change'; END IF;
  PERFORM admin_save_cost(a, '{"provider":"Uno","purpose":"x","note":"","amount":"15","period":"month","source":"founder","next_on":null}');
  PERFORM admin_save_cost(a, '{"provider":"Uno","purpose":"x","note":"","amount":"30","period":"month","source":"founder","next_on":null}');
  PERFORM admin_delete_cost(b); PERFORM admin_delete_cost(b);
  PERFORM admin_save_cost(NULL, '{"provider":"Cuatro","purpose":"","note":"","amount":"7","period":"month","source":"founder","next_on":null}');
  g := admin_get_costs();
  SELECT string_agg((x->>'provider') || ' ' || round((x->>'was')::numeric) || '>' || round((x->>'is')::numeric), ', ' ORDER BY x->>'provider') INTO t FROM jsonb_array_elements(g->'moves') x;
  IF t <> 'Cuatro 0>7, Dos 10>0, Uno 10>30' THEN RAISE EXCEPTION 'FAIL: moves %', t; END IF;
  SELECT x INTO e FROM jsonb_array_elements(g->'costs') x WHERE x->>'id' = a::text;
  IF (e->'before'->>'amount')::numeric <> 15 OR e->'before'->>'period' <> 'month' THEN RAISE EXCEPTION 'FAIL: the amount before: %', e; END IF;
  -- A later note does not move the date of the last amount.
  UPDATE admin_cost_changes SET changed_at = now() - interval '40 days' WHERE cost_id = a;
  PERFORM admin_save_cost(a, '{"provider":"Uno","purpose":"x","note":"otra nota","amount":"30","period":"month","source":"founder","next_on":null}');
  SELECT x->'before' INTO e FROM jsonb_array_elements(admin_get_costs()->'costs') x WHERE x->>'id' = a::text;
  IF (e->>'amount')::numeric <> 15 OR (e->>'on')::date > (now() - interval '38 days')::date THEN RAISE EXCEPTION 'FAIL: a note moved the date: %', e; END IF;
  IF EXISTS (SELECT 1 FROM admin_cost_changes WHERE changed_by IS NULL) THEN RAISE EXCEPTION 'FAIL: who'; END IF;
  PERFORM admin_confirm_costs();
  IF admin_get_costs()->>'confirmed_on' <> (timezone('utc', now()))::date::text THEN RAISE EXCEPTION 'FAIL: confirmed'; END IF;
  r := r || 'history, moves and confirmation ok; ';

  l := admin_save_cost_limit(NULL, '{"name":"L","kind":"usage","used":"1000000","allowance":"2000000","passed":"stops","cycle_start":"2026-12-01","renews_on":"2027-01-01","detail":"","todo":""}');
  UPDATE admin_cost_limits SET reviewed_on = '2026-01-01' WHERE id = l;
  IF admin_save_cost_limit(l, '{"name":"L","kind":"usage","used":"3","allowance":"4","passed":"billed","cycle_start":null,"renews_on":null,"detail":"","todo":""}') <> l THEN RAISE EXCEPTION 'FAIL: another limit'; END IF;
  g := admin_get_costs();
  IF jsonb_array_length(g->'limits') <> 1 OR g->'limits'->0->>'reviewed_on' <> g->>'today' OR (g->'limits'->0) ? 'updated_by' THEN RAISE EXCEPTION 'FAIL: limit %', g->'limits'; END IF;
  PERFORM admin_delete_cost_limit(l);
  r := r || 'limits ok; ';

  FOREACH bad IN ARRAY ARRAY['4242 4242 4242 4242', 'Factura 1234567', 'key_a1b2c3d4e5f6g7h8i9'] LOOP
    BEGIN
      PERFORM admin_save_cost(a, jsonb_build_object('provider', 'Uno', 'purpose', bad, 'note', '', 'amount', '1', 'period', 'month', 'source', 'founder'));
      RAISE EXCEPTION 'FAIL: accepted %', bad;
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  PERFORM admin_save_cost(a, '{"provider":"Uno","purpose":"Desde el 16-12-2026, 1.000.000 extra","note":"35 fijos y unos 20","amount":"1","period":"month","source":"founder"}');
  BEGIN PERFORM admin_save_cost(a, '{"provider":"Uno","amount":"-1","period":"month","source":"founder"}'); RAISE EXCEPTION 'FAIL: negative'; EXCEPTION WHEN check_violation THEN NULL; END;
  r := r || 'private numbers refused; ';

  PERFORM set_config('request.jwt.claims', v_member, true);
  FOREACH f IN ARRAY ARRAY['admin_get_costs()', 'admin_save_cost(NULL, ''{}'')', 'admin_delete_cost(gen_random_uuid())', 'admin_confirm_costs()', 'admin_save_cost_limit(NULL, ''{}'')', 'admin_delete_cost_limit(gen_random_uuid())'] LOOP
    BEGIN EXECUTE 'SELECT public.' || f; RAISE EXCEPTION 'FAIL: a member may call %', f;
    EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'Unauthorized%' THEN RAISE; END IF; END;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['admin_get_costs()', 'admin_save_cost(uuid,jsonb)', 'admin_delete_cost(uuid)', 'admin_confirm_costs()', 'admin_save_cost_limit(uuid,jsonb)', 'admin_delete_cost_limit(uuid)', 'admin_cost_text(text)', 'admin_cost_monthly(numeric,text)'] LOOP
    IF has_function_privilege('anon', 'public.' || f, 'EXECUTE') THEN RAISE EXCEPTION 'FAIL: signed out may call %', f; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['admin_costs', 'admin_cost_changes', 'admin_cost_limits'] LOOP
    IF has_table_privilege('authenticated', 'public.' || f, 'SELECT, INSERT, UPDATE, DELETE') OR has_table_privilege('anon', 'public.' || f, 'SELECT, INSERT, UPDATE, DELETE')
      OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || f)::regclass) THEN RAISE EXCEPTION 'FAIL: % is open', f; END IF;
  END LOOP;
  r := r || 'members and signed out refused, tables closed';
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
