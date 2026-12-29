-- Probe for 20261209100000: the owner and Community read paths keep working
-- once the column grants on profiles.date_of_birth, profiles.email and
-- profiles.contact_email are revoked, and the revoke really closes the direct reads and the direct
-- date-of-birth write.
--
-- Run on STAGING only (fixture ids are the E2E accounts there) via
-- execute_sql. The probe applies the closing revoke INSIDE its own
-- transaction; the final RAISE rolls everything back, so the grants are
-- untouched afterwards. Identities are switched with
-- SET LOCAL ROLE authenticated|anon + request.jwt.claims.

DO $probe$
DECLARE
  c_club   constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';  -- E2E club
  c_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';  -- E2E player
  v_n int; v_id uuid; v_email text; v_out text := '';
BEGIN
  -- The closing revoke, rolled back with the rest of the probe.
  REVOKE SELECT (date_of_birth, email, contact_email) ON public.profiles FROM anon, authenticated;
  REVOKE UPDATE (date_of_birth) ON public.profiles FROM authenticated;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_player, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- A1 the owner still reads their own row, with email, through profiles_self
  BEGIN
    SELECT count(*), min(id::text)::uuid, min(email) INTO v_n, v_id, v_email FROM public.profiles_self;
    v_out := v_out || E'\n' || format('%s A1 owner reads own row via profiles_self → %s row(s), own id %s, email %s',
      CASE WHEN v_n = 1 AND v_id = c_player AND v_email IS NOT NULL THEN 'PASS' ELSE 'FAIL' END, v_n, v_id = c_player, v_email IS NOT NULL);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL A1 profiles_self refused → %s %s', sqlstate, left(sqlerrm, 60));
  END;

  -- A2 the owner can still select date_of_birth through the view
  BEGIN
    EXECUTE 'SELECT count(date_of_birth) FROM public.profiles_self' INTO v_n;
    v_out := v_out || E'\nPASS A2 owner selects date_of_birth via profiles_self';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL A2 date_of_birth via profiles_self refused → %s', sqlstate);
  END;

  -- A3 the view never returns another member's row
  BEGIN
    SELECT count(*) INTO v_n FROM public.profiles_self WHERE id = c_club;
    v_out := v_out || E'\n' || format('%s A3 another member via profiles_self → %s row(s)', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL A3 errored → %s', sqlstate);
  END;

  -- B1 / B2 direct reads of the two columns on profiles are refused
  BEGIN
    EXECUTE 'SELECT count(date_of_birth) FROM public.profiles' INTO v_n;
    v_out := v_out || E'\nFAIL B1 date_of_birth readable on profiles';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s B1 date_of_birth on profiles refused → %s', CASE WHEN sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END, sqlstate);
  END;
  BEGIN
    EXECUTE 'SELECT count(email) FROM public.profiles' INTO v_n;
    v_out := v_out || E'\nFAIL B2 email readable on profiles';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s B2 email on profiles refused → %s', CASE WHEN sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END, sqlstate);
  END;

  BEGIN
    EXECUTE 'SELECT count(contact_email) FROM public.profiles' INTO v_n;
    v_out := v_out || E'\nFAIL B2b contact_email readable on profiles';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s B2b contact_email on profiles refused → %s', CASE WHEN sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END, sqlstate);
  END;
  BEGIN
    EXECUTE 'SELECT count(*) FROM (SELECT contact_email FROM public.profiles_self) x' INTO v_n;
    EXECUTE 'SELECT count(contact_email_masked) FROM public.profiles WHERE id = $1' INTO v_n USING c_club;
    v_out := v_out || E'\nPASS B2c owner reads contact_email via profiles_self, others the masked one';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL B2c refused → %s %s', sqlstate, left(sqlerrm, 60));
  END;

  -- B3 other columns on profiles still read normally
  BEGIN
    EXECUTE 'SELECT count(id) FROM public.profiles WHERE id = $1' INTO v_n USING c_club;
    v_out := v_out || E'\n' || format('%s B3 public columns on profiles still readable → %s row(s)', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL B3 public columns refused → %s', sqlstate);
  END;

  -- C1 the owner cannot write date_of_birth directly
  BEGIN
    EXECUTE 'UPDATE public.profiles SET date_of_birth = date_of_birth WHERE id = $1' USING c_player;
    v_out := v_out || E'\nFAIL C1 direct date_of_birth update accepted';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s C1 direct date_of_birth update refused → %s', CASE WHEN sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END, sqlstate);
  END;

  -- C2 the owner can still update an ordinary column
  BEGIN
    EXECUTE 'UPDATE public.profiles SET bio = bio WHERE id = $1' USING c_player;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_out := v_out || E'\n' || format('%s C2 ordinary profile update → %s row(s)', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL C2 ordinary profile update refused → %s %s', sqlstate, left(sqlerrm, 60));
  END;

  -- D1 the Community list still loads for a member
  BEGIN
    SELECT count(*) INTO v_n FROM public.get_top_community_members(NULL, 5, 'completeness', false);
    v_out := v_out || E'\n' || format('PASS D1 get_top_community_members runs → %s row(s)', v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL D1 get_top_community_members refused → %s %s', sqlstate, left(sqlerrm, 60));
  END;

  -- D2 ages still come from the server
  BEGIN
    SELECT count(*) INTO v_n FROM public.get_profile_ages(ARRAY[c_player]);
    v_out := v_out || E'\n' || format('PASS D2 get_profile_ages runs → %s row(s)', v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL D2 get_profile_ages refused → %s %s', sqlstate, left(sqlerrm, 60));
  END;

  -- D3 the owner's own completeness, which reads the whole row
  BEGIN
    PERFORM public.get_my_profile_completeness();
    v_out := v_out || E'\nPASS D3 get_my_profile_completeness runs';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL D3 get_my_profile_completeness refused → %s %s', sqlstate, left(sqlerrm, 60));
  END;

  -- D4 the club's list of its opportunities still loads
  BEGIN
    SELECT count(*) INTO v_n FROM public.fetch_club_opportunities_with_counts(c_club);
    v_out := v_out || E'\nPASS D4 fetch_club_opportunities_with_counts runs';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('FAIL D4 fetch_club_opportunities_with_counts refused → %s %s', sqlstate, left(sqlerrm, 60));
  END;

  -- E1 the unused country review view is closed to members
  BEGIN
    EXECUTE 'SELECT count(*) FROM public.profiles_pending_country_review' INTO v_n;
    v_out := v_out || E'\nFAIL E1 profiles_pending_country_review readable by a member';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s E1 profiles_pending_country_review refused → %s', CASE WHEN sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END, sqlstate);
  END;
  EXECUTE 'RESET ROLE';

  -- F1 anon cannot use profiles_self at all
  PERFORM set_config('request.jwt.claims', '', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    EXECUTE 'SELECT count(*) FROM public.profiles_self' INTO v_n;
    v_out := v_out || E'\n' || format('FAIL F1 anon read profiles_self → %s row(s)', v_n);
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s F1 anon refused on profiles_self → %s', CASE WHEN sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END, sqlstate);
  END;
  EXECUTE 'RESET ROLE';

  RAISE EXCEPTION 'PROBE RESULTS (rolled back):%', v_out;
END
$probe$;
