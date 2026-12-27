-- Probe for 20261224090000: a player, coach or umpire with no birth date is
-- hidden from visitors once the 14 days are over, and comes back when the date
-- is given. Run on STAGING only (fixture ids are the E2E accounts there) via
-- execute_sql, as one statement batch. Identities are switched with
-- request.jwt.claims and SET LOCAL ROLE. Everything happens in one transaction
-- that the final RAISE rolls back.
--
-- Expected, per line "<step> <viewer>: ...":
--   1 day 15   anon subject=0, member subject=0, owner own row=1 and
--              own applications=1, admin subject=1, publisher subject_app=0
--              with list = count_fn, publisher subject profile=0
--   2 day 13   every subject value 1, list = count_fn
--   3 date     every subject value 1, list = count_fn
-- Any "ERROR ..." value is a failure (a permission error on a member's read
-- of profiles is the trap this probe exists for).

BEGIN;
CREATE TEMP TABLE proof_r (k text, v text) ON COMMIT DROP;
GRANT ALL ON proof_r TO anon, authenticated;
CREATE FUNCTION pg_temp.measure(p_tag text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade';
  other constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';
  club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  opp constant uuid := '7a09ddbd-b23e-4c00-82c3-80aab9f09e52';
  adm uuid; n int; t int; e text;
BEGIN
  SELECT id INTO adm FROM auth.users WHERE (raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  -- signed-out
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    SELECT count(*) FILTER (WHERE id = s), count(*) INTO n, t FROM public.profiles;
    INSERT INTO proof_r VALUES (p_tag || ' anon', format('subject=%s total=%s', n, t));
    PERFORM full_name, role, avatar_url FROM public.profiles LIMIT 5;
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' anon', 'ERROR ' || left(SQLERRM, 90)); END;
  EXECUTE 'RESET ROLE';
  -- another member
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', other, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    SELECT count(*) FILTER (WHERE id = s), count(*) INTO n, t FROM public.profiles;
    INSERT INTO proof_r VALUES (p_tag || ' member', format('subject=%s total=%s', n, t));
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' member', 'ERROR ' || left(SQLERRM, 90)); END;
  EXECUTE 'RESET ROLE';
  -- the owner
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', s, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n FROM public.profiles WHERE id = s;
  INSERT INTO proof_r VALUES (p_tag || ' owner', 'own row=' || n);
  SELECT count(*) INTO n FROM public.opportunity_applications WHERE applicant_id = s;
  INSERT INTO proof_r VALUES (p_tag || ' owner', 'own applications=' || n);
  EXECUTE 'RESET ROLE';
  -- admin
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', adm, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n FROM public.profiles WHERE id = s;
  INSERT INTO proof_r VALUES (p_tag || ' admin', 'subject=' || n);
  EXECUTE 'RESET ROLE';
  -- the publisher
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', club, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    SELECT count(*) FILTER (WHERE applicant_id = s), count(*) INTO n, t FROM public.opportunity_applications WHERE opportunity_id = opp;
    SELECT applicant_count INTO e FROM public.fetch_club_opportunities_with_counts(club, true, 200) WHERE id = opp;
    INSERT INTO proof_r VALUES (p_tag || ' publisher', format('subject_app=%s list=%s count_fn=%s', n, t, e));
    SELECT count(*) INTO n FROM public.profiles WHERE id = s;
    INSERT INTO proof_r VALUES (p_tag || ' publisher', 'subject profile=' || n);
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' publisher', 'ERROR ' || left(SQLERRM, 90)); END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END $f$;

DO $t$
DECLARE s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade'; opp constant uuid := '7a09ddbd-b23e-4c00-82c3-80aab9f09e52';
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET date_of_birth = NULL, dob_required_since = now() - interval '15 days',
         is_test_account = false, onboarding_completed = true, is_blocked = false, frozen_minor_at = NULL WHERE id = s;
  INSERT INTO public.opportunity_applications (opportunity_id, applicant_id)
    SELECT opp, s WHERE NOT EXISTS (SELECT 1 FROM public.opportunity_applications WHERE opportunity_id = opp AND applicant_id = s);
  SET LOCAL session_replication_role = origin;
END $t$;

DO $t$
DECLARE s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade'; r text;
BEGIN
  PERFORM pg_temp.measure('1 day 15, past the deadline');
  -- inside the 14 days: still visible
  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET dob_required_since = now() - interval '13 days' WHERE id = s;
  SET LOCAL session_replication_role = origin;
  PERFORM pg_temp.measure('2 day 13, inside the 14 days');
  -- gives the date (support path, triggers on)
  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET dob_required_since = now() - interval '15 days' WHERE id = s;
  SET LOCAL session_replication_role = origin;
  UPDATE public.profiles SET date_of_birth = DATE '1995-05-05', dob_required_since = NULL WHERE id = s;
  PERFORM pg_temp.measure('3 date given');
  SELECT string_agg(k || ': ' || v, ' | ' ORDER BY k, v) INTO r FROM proof_r;
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
