-- Probe for 20261208100000: admin_get_profile_emails returns account emails
-- to platform admins only. Run on STAGING only (fixture ids are the E2E
-- accounts there) via execute_sql. Identities are switched with
-- SET LOCAL ROLE authenticated|anon + request.jwt.claims. Read-only; the
-- final RAISE rolls the transaction back and prints the results.

DO $probe$
DECLARE
  c_club   constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';  -- E2E club
  c_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';  -- E2E player
  v_n int; v_out text := '';
BEGIN
  -- A1 a signed-in member who is not an admin is refused
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_player, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    SELECT count(*) INTO v_n FROM public.admin_get_profile_emails(ARRAY[c_club]);
    v_out := v_out || E'\n' || format('FAIL A1 member read %s email row(s)', v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s A1 member refused → %s', CASE WHEN sqlerrm = 'Unauthorized' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 60));
  END;
  EXECUTE 'RESET ROLE';

  -- A2 anon cannot execute it at all
  PERFORM set_config('request.jwt.claims', '', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    SELECT count(*) INTO v_n FROM public.admin_get_profile_emails(ARRAY[c_club]);
    v_out := v_out || E'\n' || format('FAIL A2 anon read %s email row(s)', v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s A2 anon refused → %s', CASE WHEN sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 60));
  END;
  EXECUTE 'RESET ROLE';

  -- B1 an admin gets one row per existing id, with an email
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM public.admin_get_profile_emails(ARRAY[c_club, c_player]) WHERE email IS NOT NULL;
  v_out := v_out || E'\n' || format('%s B1 admin reads 2 ids → %s row(s) with email', CASE WHEN v_n = 2 THEN 'PASS' ELSE 'FAIL' END, v_n);

  -- B2 an empty list returns nothing, and more than 200 ids is refused
  SELECT count(*) INTO v_n FROM public.admin_get_profile_emails(ARRAY[]::uuid[]);
  v_out := v_out || E'\n' || format('%s B2 empty list → %s row(s)', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);
  BEGIN
    SELECT count(*) INTO v_n FROM public.admin_get_profile_emails(ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 201)));
    v_out := v_out || E'\nFAIL B3 201 ids accepted';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s B3 201 ids refused → %s', CASE WHEN sqlerrm LIKE 'too many ids%' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 60));
  END;
  EXECUTE 'RESET ROLE';

  RAISE EXCEPTION 'PROBE RESULTS (rolled back):%', v_out;
END
$probe$;
