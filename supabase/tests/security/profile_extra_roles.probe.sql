-- Probe for 20270125100000: the second role of a member.
-- Run on STAGING only via execute_sql, as one batch. Everything it writes is
-- rolled back by the final RAISE. Pass = "profile extra roles: all ok".
BEGIN;
DO $probe$
DECLARE
  pl uuid; co uuid; ot uuid; r jsonb; n int; t text[]; v record;
BEGIN
  SELECT id INTO pl FROM public.profiles WHERE role = 'player' AND is_test_account IS TRUE AND onboarding_completed
     AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at) ORDER BY created_at LIMIT 1;
  SELECT id INTO co FROM public.profiles WHERE role = 'coach' AND is_test_account IS TRUE AND onboarding_completed
     AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at) ORDER BY created_at LIMIT 1;
  SELECT id INTO ot FROM public.profiles WHERE role = 'club' AND is_test_account IS TRUE AND onboarding_completed
     AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at) ORDER BY created_at LIMIT 1;
  IF pl IS NULL OR co IS NULL OR ot IS NULL THEN RAISE EXCEPTION 'FAIL: no test accounts to try on'; END IF;
  DELETE FROM public.profile_extra_roles WHERE profile_id IN (pl, co);
  DELETE FROM public.app_settings WHERE key = 'two_roles_door';
  UPDATE public.profiles SET date_of_birth = DATE '1995-05-05', coach_recruits_for_team = true WHERE id = pl;
  UPDATE public.profiles SET date_of_birth = DATE '1990-01-01' WHERE id = co;

  -- 1. Door closed by default: nobody adds, and the answer says why.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', pl, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.two_roles_door();
  IF r->>'reason' <> 'door_closed' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 1a: %', r; END IF;
  r := public.save_extra_role('coach', p_coach_specialization => 'head_coach');
  IF r->>'error' <> 'door_closed' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 1b: %', r; END IF;
  -- The table itself is closed.
  BEGIN
    PERFORM 1 FROM public.profile_extra_roles LIMIT 1;
    RESET ROLE; RAISE EXCEPTION 'FAIL 1c: the app reads the table';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.has_role(pl, 'coach');
    RESET ROLE; RAISE EXCEPTION 'FAIL 1d: the app calls has_role';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;

  -- 2. Door for test accounts: a player adds coach. The others are tidied.
  INSERT INTO public.app_settings (key, value) VALUES ('two_roles_door', 'test');
  SET LOCAL ROLE authenticated;
  r := public.two_roles_door();
  IF r->>'can_add' <> 'coach' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 2a: %', r; END IF;
  r := public.save_extra_role('player', p_position => 'defender', p_playing_category => 'adult_women');
  IF (r->>'success')::boolean THEN RESET ROLE; RAISE EXCEPTION 'FAIL 2b: added the main role again'; END IF;
  r := public.save_extra_role('coach', p_coach_specialization => 'nonsense');
  IF r->>'error' <> 'invalid' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 2c: %', r; END IF;
  r := public.save_extra_role('coach', p_position => 'defender', p_coach_specialization => 'head_coach',
        p_coach_other_specializations => ARRAY['assistant_coach', 'head_coach', 'assistant_coach', 'youth_coach', 'goalkeeper_coach'],
        p_coaching_categories => ARRAY['adult_women', 'adult_women'], p_club_name => '  Probe HC  ');
  IF NOT (r->>'success')::boolean THEN RESET ROLE; RAISE EXCEPTION 'FAIL 2d: %', r; END IF;
  IF NOT public.my_roles_include('coach') OR NOT public.my_roles_include('player') THEN RESET ROLE; RAISE EXCEPTION 'FAIL 2e'; END IF;
  r := public.two_roles_door();
  IF r->>'reason' <> 'has_role' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 2f: %', r; END IF;
  RESET ROLE;
  SELECT * INTO v FROM public.profile_extra_roles WHERE profile_id = pl;
  IF v.coach_other_specializations <> ARRAY['assistant_coach', 'youth_coach'] OR v."position" IS NOT NULL
     OR v.coaching_categories <> ARRAY['adult_women'] OR v.current_club <> 'Probe HC' OR v.open THEN
    RAISE EXCEPTION 'FAIL 2g: %', to_jsonb(v); END IF;

  -- 3. A second role never recruits, even with the flag turned on by hand.
  IF NOT public.has_role(pl, 'coach') OR public.is_recruiter(pl) THEN RAISE EXCEPTION 'FAIL 3: recruiter through a second role'; END IF;

  -- 4. Others read it; a second role ON at once is impossible.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ot, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.get_profile_extra_roles(ARRAY[pl, co]);
  RESET ROLE;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 4a: another member reads % rows', n; END IF;
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  SET LOCAL ROLE anon;
  SELECT count(*) INTO n FROM public.get_profile_extra_roles(ARRAY[pl]);
  RESET ROLE;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 4b: signed out reads % rows', n; END IF;
  BEGIN
    INSERT INTO public.profile_extra_roles (profile_id, role, "position", playing_category) VALUES (pl, 'player', 'defender', 'adult_women');
    RAISE EXCEPTION 'FAIL 4c: two roles on';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 5. The open flag, and editing with the door closed.
  DELETE FROM public.app_settings WHERE key = 'two_roles_door';
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', pl, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.set_extra_role_open(true);
  IF NOT (r->>'success')::boolean THEN RESET ROLE; RAISE EXCEPTION 'FAIL 5a: %', r; END IF;
  r := public.save_extra_role('coach', p_coach_specialization => 'other', p_coach_specialization_custom => 'Video');
  IF NOT (r->>'success')::boolean THEN RESET ROLE; RAISE EXCEPTION 'FAIL 5b: %', r; END IF;
  RESET ROLE;
  SELECT * INTO v FROM public.profile_extra_roles WHERE profile_id = pl;
  IF NOT v.open OR v.coach_specialization_custom <> 'Video' OR cardinality(v.coach_other_specializations) <> 0 THEN RAISE EXCEPTION 'FAIL 5c: %', to_jsonb(v); END IF;

  -- 6. Hidden: a frozen member's second role is not returned, and a block hides it.
  UPDATE public.profiles SET frozen_minor_at = now() WHERE id = pl;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ot, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.get_profile_extra_roles(ARRAY[pl]);
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 6a: a frozen member''s role is read'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', pl, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.save_extra_role('coach', p_coach_specialization => 'head_coach');
  IF r->>'error' <> 'unavailable' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 6b: %', r; END IF;
  RESET ROLE;
  UPDATE public.profiles SET frozen_minor_at = NULL WHERE id = pl;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ot, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.block_user(pl);
  SELECT count(*) INTO n FROM public.get_profile_extra_roles(ARRAY[pl]);
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 6c: a blocked pair reads the role'; END IF;

  -- 7. Removing: gone for others at once, kept for the member, and no way back while the door is closed.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', pl, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.remove_extra_role();
  IF NOT (r->>'removed')::boolean THEN RESET ROLE; RAISE EXCEPTION 'FAIL 7a: %', r; END IF;
  SELECT count(*) INTO n FROM public.get_my_extra_role() WHERE NOT is_on AND coach_specialization = 'other';
  IF n <> 1 THEN RESET ROLE; RAISE EXCEPTION 'FAIL 7b: the member lost their details'; END IF;
  IF public.my_roles_include('coach') THEN RESET ROLE; RAISE EXCEPTION 'FAIL 7c: a removed role still counts'; END IF;
  r := public.save_extra_role('coach', p_coach_specialization => 'head_coach');
  IF r->>'error' <> 'door_closed' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 7d: %', r; END IF;
  r := public.set_extra_role_open(true);
  IF r->>'error' <> 'no_role' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 7e: %', r; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  SET LOCAL ROLE anon;
  SELECT count(*) INTO n FROM public.get_profile_extra_roles(ARRAY[pl]);
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 7f: a removed role is read'; END IF;
  IF (SELECT open FROM public.profile_extra_roles WHERE profile_id = pl) THEN RAISE EXCEPTION 'FAIL 7g: removed but open'; END IF;

  -- 8. Who can add: the 'coaches' door, a birth date, 18 or over, a main role of player or coach.
  INSERT INTO public.app_settings (key, value) VALUES ('two_roles_door', 'coaches');
  UPDATE public.profiles SET is_test_account = false WHERE id IN (pl, co);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', pl, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.two_roles_door();
  RESET ROLE;
  IF r->>'reason' <> 'door_closed' THEN RAISE EXCEPTION 'FAIL 8a: a player passes the coaches door: %', r; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', co, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.two_roles_door();
  IF r->>'can_add' <> 'player' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 8b: %', r; END IF;
  r := public.save_extra_role('player', p_position => 'goalkeeper', p_secondary_position => 'goalkeeper', p_playing_category => 'adult_men', p_open => true);
  IF NOT (r->>'success')::boolean THEN RESET ROLE; RAISE EXCEPTION 'FAIL 8c: %', r; END IF;
  r := public.remove_extra_role();
  RESET ROLE;
  SELECT * INTO v FROM public.profile_extra_roles WHERE profile_id = co;
  IF v.secondary_position IS NOT NULL OR v.removed_at IS NULL THEN RAISE EXCEPTION 'FAIL 8d: %', to_jsonb(v); END IF;
  UPDATE public.profiles SET date_of_birth = (now() - interval '17 years')::date WHERE id = co;
  SET LOCAL ROLE authenticated;
  r := public.two_roles_door();
  RESET ROLE;
  IF r->>'reason' NOT IN ('under_18', 'unavailable') THEN RAISE EXCEPTION 'FAIL 8e: %', r; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ot, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.two_roles_door();
  RESET ROLE;
  IF r->>'reason' <> 'main_role' THEN RAISE EXCEPTION 'FAIL 8f: %', r; END IF;

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE EXCEPTION 'profile extra roles: all ok';
END
$probe$;
ROLLBACK;
