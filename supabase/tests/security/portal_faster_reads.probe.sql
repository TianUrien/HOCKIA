-- Probe: faster portal reads (20270114100000). Run against staging after the
-- migration. Rolled back. Expected: "portal faster reads: all ok".
BEGIN;
DO $t$
DECLARE v_method text; n int; v_rows int; v_admin uuid; j jsonb;
BEGIN
  IF has_function_privilege('anon', 'public.admin_get_opportunities_summary()', 'execute') THEN RAISE EXCEPTION 'FAIL: a visitor can read the summary'; END IF;
  IF has_function_privilege('authenticated', 'public.admin_retention_facts(integer[], text, text, date, date, text, integer, text, text)', 'execute') THEN RAISE EXCEPTION 'FAIL: members can read who came back'; END IF;

  -- Who came back, against the same question asked person by person.
  FOREACH v_method IN ARRAY ARRAY['bracket', 'on', 'on_or_after'] LOOP
    SELECT count(*), count(*) FILTER (WHERE f.retained IS DISTINCT FROM (f.eligible AND EXISTS (
             SELECT 1 FROM user_engagement_daily u WHERE u.user_id = f.user_id AND u.date >= f.cohort_date
                AND public.retention_day_matches(u.date, f.cohort_date, f.day_n, v_method))))
      INTO v_rows, n
      FROM admin_retention_facts(ARRAY[7, 30, 90], 'any', v_method) f;
    IF v_rows = 0 THEN RAISE EXCEPTION 'FAIL: no members to compare'; END IF;
    IF n > 0 THEN RAISE EXCEPTION 'FAIL: % rows differ with %', n, v_method; END IF;
    -- One row per member and checkpoint, never more.
    SELECT count(*) INTO n FROM (SELECT 1 FROM admin_retention_facts(ARRAY[7, 30, 90], 'any', v_method) f GROUP BY f.user_id, f.day_n HAVING count(*) > 1) d;
    IF n > 0 THEN RAISE EXCEPTION 'FAIL: % members counted twice with %', n, v_method; END IF;
  END LOOP;

  -- The page itself: a member is refused, an administrator gets every section.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', (SELECT id FROM profiles WHERE role = 'player' LIMIT 1), 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM admin_get_opportunities_summary();
    RAISE EXCEPTION 'FAIL: a member can read the summary';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF;
  END;
  SELECT u.id INTO v_admin FROM auth.users u WHERE coalesce((u.raw_app_meta_data->>'is_admin')::boolean, false) LIMIT 1;
  IF v_admin IS NULL THEN RAISE EXCEPTION 'FAIL: needs an administrator'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  j := admin_get_opportunities_summary();
  SELECT count(*) INTO n FROM jsonb_each(j) e WHERE e.value = 'null'::jsonb;
  IF n > 0 THEN RAISE EXCEPTION 'FAIL: % sections did not load', n; END IF;

  RAISE NOTICE 'portal faster reads: all ok';
END $t$;
ROLLBACK;
