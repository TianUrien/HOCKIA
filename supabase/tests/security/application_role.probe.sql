-- Probe for 20270126100000: applying with the second role.
-- Run on STAGING only via execute_sql, as one batch. Everything it writes is
-- rolled back by the final RAISE. Pass = "application role: all ok".
BEGIN;
DO $probe$
DECLARE
  pl uuid; co uuid; oc record; om record; ow record; a record; n int; r record;
BEGIN
  SELECT id INTO pl FROM public.profiles WHERE role = 'player' AND is_test_account IS TRUE AND onboarding_completed
     AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at) ORDER BY created_at LIMIT 1;
  -- A coach who publishes nothing, so no opportunity below is their own.
  SELECT p.id INTO co FROM public.profiles p WHERE p.role = 'coach' AND p.is_test_account IS TRUE AND p.onboarding_completed
     AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
     AND NOT EXISTS (SELECT 1 FROM public.opportunities o WHERE o.club_id = p.id) ORDER BY p.created_at LIMIT 1;
  SELECT o.id, o.club_id INTO oc FROM public.opportunities o JOIN public.profiles c ON c.id = o.club_id
   WHERE o.status = 'open' AND o.opportunity_type = 'coach' AND o.eu_passport_required IS NOT TRUE
     AND c.is_test_account IS TRUE AND o.club_id NOT IN (pl, co) ORDER BY o.created_at DESC LIMIT 1;
  SELECT o.id, o.club_id INTO om FROM public.opportunities o JOIN public.profiles c ON c.id = o.club_id
   WHERE o.status = 'open' AND o.opportunity_type = 'player' AND o.gender::text = 'Men' AND o.eu_passport_required IS NOT TRUE
     AND c.is_test_account IS TRUE AND o.club_id NOT IN (pl, co) ORDER BY o.created_at DESC LIMIT 1;
  SELECT o.id, o.club_id INTO ow FROM public.opportunities o JOIN public.profiles c ON c.id = o.club_id
   WHERE o.status = 'open' AND o.opportunity_type = 'player' AND o.gender::text = 'Women'
     AND c.is_test_account IS TRUE AND o.club_id NOT IN (pl, co) ORDER BY o.created_at DESC LIMIT 1;
  IF pl IS NULL OR co IS NULL OR oc.id IS NULL OR om.id IS NULL OR ow.id IS NULL THEN RAISE EXCEPTION 'FAIL: nothing to try on'; END IF;
  DELETE FROM public.opportunity_applications WHERE applicant_id IN (pl, co) AND opportunity_id IN (oc.id, om.id, ow.id);
  DELETE FROM public.profile_extra_roles WHERE profile_id IN (pl, co);
  -- No nationality on file: the EU rule never blocks, so only the team rule is tried.
  UPDATE public.profiles SET nationality_country_id = NULL, nationality2_country_id = NULL, date_of_birth = DATE '1992-02-02',
         gender = CASE WHEN id = pl THEN 'Men' ELSE NULL END WHERE id IN (pl, co);

  -- 1. One role, as today: a player applies to play; what the app sends for the new columns is thrown away.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', pl, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.opportunity_applications (opportunity_id, applicant_id, applied_as, role_facts)
    VALUES (om.id, pl, 'coach', '{"role":"coach","coach_specialization":"head_coach"}');
  BEGIN
    INSERT INTO public.opportunity_applications (opportunity_id, applicant_id) VALUES (ow.id, pl);
    RESET ROLE; RAISE EXCEPTION 'FAIL 1b: a men''s player applied to a women''s team';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%women%' THEN RESET ROLE; RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public.opportunity_applications (opportunity_id, applicant_id) VALUES (oc.id, pl);
    RESET ROLE; RAISE EXCEPTION 'FAIL 1c: a player with one role applied to coach';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  SELECT * INTO a FROM public.opportunity_applications WHERE opportunity_id = om.id AND applicant_id = pl;
  IF a.applied_as IS NOT NULL OR a.role_facts IS NOT NULL OR a.status::text <> 'pending' THEN RAISE EXCEPTION 'FAIL 1a: %', to_jsonb(a); END IF;

  -- 2. The player adds coach: now they can apply to coach, and the server writes the role and the copy.
  INSERT INTO public.profile_extra_roles (profile_id, role, coach_specialization, coach_other_specializations, coaching_categories, current_club, open)
    VALUES (pl, 'coach', 'assistant_coach', ARRAY['youth_coach'], ARRAY['adult_men'], 'Probe HC', true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.opportunity_applications (opportunity_id, applicant_id) VALUES (oc.id, pl);
  RESET ROLE;
  SELECT * INTO a FROM public.opportunity_applications WHERE opportunity_id = oc.id AND applicant_id = pl;
  IF a.applied_as IS DISTINCT FROM 'coach' OR a.role_facts->>'coach_specialization' <> 'assistant_coach'
     OR a.role_facts->>'club_name' <> 'Probe HC' OR a.role_facts->'coach_other_specializations' <> '["youth_coach"]'::jsonb
     OR a.role_facts ? 'open' THEN RAISE EXCEPTION 'FAIL 2: %', to_jsonb(a); END IF;

  -- 3. The club reads the LIVE row while the role is on, the COPY once it is removed.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', oc.club_id, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT * INTO r FROM public.get_application_role_facts(ARRAY[a.id]);
  RESET ROLE;
  IF r.is_live IS NOT TRUE OR (r.facts->>'open')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL 3a: %', to_jsonb(r); END IF;
  UPDATE public.profile_extra_roles SET coach_specialization = 'head_coach', coach_other_specializations = '{}' WHERE profile_id = pl;
  SET LOCAL ROLE authenticated;
  SELECT * INTO r FROM public.get_application_role_facts(ARRAY[a.id]);
  RESET ROLE;
  IF r.facts->>'coach_specialization' <> 'head_coach' THEN RAISE EXCEPTION 'FAIL 3b: the live row is not read: %', to_jsonb(r); END IF;
  UPDATE public.profile_extra_roles SET removed_at = now(), open = false WHERE profile_id = pl;
  SET LOCAL ROLE authenticated;
  SELECT * INTO r FROM public.get_application_role_facts(ARRAY[a.id]);
  RESET ROLE;
  IF r.is_live IS NOT FALSE OR r.facts->>'coach_specialization' <> 'assistant_coach' OR r.facts ? 'open' THEN
    RAISE EXCEPTION 'FAIL 3c: the copy is not what was sent: %', to_jsonb(r); END IF;
  -- Somebody else gets nothing; a frozen applicant is hidden from the club (Legal).
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', co, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.get_application_role_facts(ARRAY[a.id]);
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 3d: a stranger reads the role facts'; END IF;
  UPDATE public.profiles SET frozen_minor_at = now() WHERE id = pl;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', oc.club_id, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.get_application_role_facts(ARRAY[a.id]);
  IF n <> 0 THEN RESET ROLE; RAISE EXCEPTION 'FAIL 3e: the club reads a frozen member''s role facts'; END IF;
  SELECT count(*) INTO n FROM public.opportunity_applications WHERE id = a.id;
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 3f: the club reads a frozen member''s application'; END IF;
  UPDATE public.profiles SET frozen_minor_at = NULL WHERE id = pl;
  -- With the role removed they cannot apply to coach any more.
  DELETE FROM public.opportunity_applications WHERE id = a.id;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', pl, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.opportunity_applications (opportunity_id, applicant_id) VALUES (oc.id, pl);
    RESET ROLE; RAISE EXCEPTION 'FAIL 3g: applied with a removed role';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;

  -- 4. A coach who adds player: the team rule reads the category of the player role.
  INSERT INTO public.profile_extra_roles (profile_id, role, "position", playing_category) VALUES (co, 'player', 'defender', 'adult_men');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', co, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.opportunity_applications (opportunity_id, applicant_id) VALUES (ow.id, co);
    RESET ROLE; RAISE EXCEPTION 'FAIL 4a: a men''s second role applied to a women''s team';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%women%' THEN RESET ROLE; RAISE; END IF;
  END;
  INSERT INTO public.opportunity_applications (opportunity_id, applicant_id) VALUES (om.id, co);
  RESET ROLE;
  SELECT * INTO a FROM public.opportunity_applications WHERE opportunity_id = om.id AND applicant_id = co;
  IF a.applied_as IS DISTINCT FROM 'player' OR a.role_facts->>'position' <> 'defender' OR a.role_facts ? 'coach_other_specializations' THEN
    RAISE EXCEPTION 'FAIL 4b: %', to_jsonb(a); END IF;

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE EXCEPTION 'application role: all ok';
END
$probe$;
ROLLBACK;
