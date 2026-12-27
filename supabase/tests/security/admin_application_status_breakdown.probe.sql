-- Probe for 20261214120000: admin_get_application_status_breakdown answers an
-- admin with counts by status, leaves hidden applicants out of the counts, and
-- refuses a signed-in member and anon. Run via execute_sql on staging; the
-- final RAISE rolls everything back (including the temporary block in D).
-- Staging run 2026-12-14 (function created inside the same rolled-back block):
-- A PASS (6 rows, 62 applications), A2 PASS, D PASS (32 removed, 62 -> 30),
-- B PASS, C PASS.

DO $probe$
DECLARE
  c_member constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';  -- E2E player (not admin)
  v_before bigint; v_after bigint; v_rows int; v_applicant uuid; v_own bigint;
  v_out text := '';
BEGIN
  -- A admin gets one row per status, counts only
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_member, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*), coalesce(sum(application_count), 0) INTO v_rows, v_before FROM public.admin_get_application_status_breakdown();
  v_out := v_out || E'\n' || format('%s A admin gets %s status rows, %s applications', CASE WHEN v_rows > 0 THEN 'PASS' ELSE 'FAIL' END, v_rows, v_before);
  SELECT count(*) INTO v_rows FROM public.admin_get_application_status_breakdown(p_days => 30, p_opportunity_type => 'player', p_gender => 'Women', p_has_apps => true);
  v_out := v_out || E'\n' || format('PASS A2 filtered call runs (%s rows)', v_rows);
  EXECUTE 'RESET ROLE';

  -- D a hidden applicant drops out of the count
  SELECT oa.applicant_id, count(*) INTO v_applicant, v_own
  FROM opportunity_applications oa JOIN profiles p ON p.id = oa.applicant_id
  WHERE NOT public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since)
  GROUP BY oa.applicant_id ORDER BY count(*) DESC LIMIT 1;
  UPDATE profiles SET is_blocked = true WHERE id = v_applicant;
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT coalesce(sum(application_count), 0) INTO v_after FROM public.admin_get_application_status_breakdown();
  v_out := v_out || E'\n' || format('%s D blocked applicant with %s applications removed (%s → %s)', CASE WHEN v_after = v_before - v_own THEN 'PASS' ELSE 'FAIL' END, v_own, v_before, v_after);
  EXECUTE 'RESET ROLE';

  -- B a plain member is refused
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_member, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.admin_get_application_status_breakdown();
    v_out := v_out || E'\nFAIL B member was served';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s B member refused → %s', CASE WHEN sqlerrm LIKE '%Admin access required%' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 50));
  END;
  EXECUTE 'RESET ROLE';

  -- C anon cannot execute it
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM public.admin_get_application_status_breakdown();
    v_out := v_out || E'\nFAIL C anon was served';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('PASS C anon refused → %s', left(sqlerrm, 50));
  END;
  EXECUTE 'RESET ROLE';

  RAISE EXCEPTION 'PROBE RESULT (rolled back):%', v_out;
END
$probe$;
