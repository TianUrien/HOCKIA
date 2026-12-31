-- Probe for 20270127100000: fit for an applicant's second role.
-- Run on STAGING only via execute_sql, as one batch. Everything it writes is
-- rolled back by the final RAISE. Pass = "club fit second role: all ok".
BEGIN;
DO $probe$
DECLARE
  oc record; op record; pl uuid; co uuid; f record; f0 record; n int;
BEGIN
  SELECT o.id, o.club_id, o.position::text AS pos, o.gender::text AS team INTO oc
    FROM public.opportunities o JOIN public.profiles c ON c.id = o.club_id
   WHERE o.opportunity_type = 'coach' AND o.position IS NOT NULL AND o.position::text <> 'other_coach'
     AND o.gender::text IN ('Men', 'Women') AND c.is_test_account IS TRUE AND public.is_recruiter(o.club_id)
   ORDER BY o.created_at DESC LIMIT 1;
  SELECT o.id, o.club_id, o.position::text AS pos, o.gender::text AS team INTO op
    FROM public.opportunities o JOIN public.profiles c ON c.id = o.club_id
   WHERE o.opportunity_type = 'player' AND o.position IS NOT NULL AND o.gender::text IN ('Men', 'Women')
     AND c.is_test_account IS TRUE AND public.is_recruiter(o.club_id)
   ORDER BY o.created_at DESC LIMIT 1;
  SELECT id INTO pl FROM public.profiles WHERE role = 'player' AND is_test_account IS TRUE AND onboarding_completed
     AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at) AND id NOT IN (oc.club_id, op.club_id) ORDER BY created_at LIMIT 1;
  SELECT id INTO co FROM public.profiles WHERE role = 'coach' AND is_test_account IS TRUE AND onboarding_completed
     AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at) AND id NOT IN (oc.club_id, op.club_id) ORDER BY created_at LIMIT 1;
  IF oc.id IS NULL OR op.id IS NULL OR pl IS NULL OR co IS NULL THEN RAISE EXCEPTION 'FAIL: nothing to try on'; END IF;
  DELETE FROM public.profile_extra_roles WHERE profile_id IN (pl, co);
  UPDATE public.profiles SET date_of_birth = DATE '1992-02-02', open_to_play = (id = pl), open_to_coach = (id = co), open_to_opportunities = FALSE WHERE id IN (pl, co);

  -- 1. A PLAYER with no coach role, on a coaching opportunity: grey, no points, marked not applicable.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', oc.club_id, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT * INTO f0 FROM public.compute_club_fit(oc.club_id, pl, oc.team, NULL, oc.id);
  IF f0.state IS DISTINCT FROM 'grey' OR f0.score <> 0 OR (f0.components->>'not_applicable')::boolean IS NOT TRUE THEN
    RESET ROLE; RAISE EXCEPTION 'FAIL 1: fit of the wrong kind: %', to_jsonb(f0); END IF;
  -- With no opportunity in the context nothing changes: the player still gets a row.
  SELECT * INTO f0 FROM public.compute_club_fit(oc.club_id, pl, oc.team, NULL, NULL);
  IF NOT FOUND OR f0.components ? 'not_applicable' THEN RESET ROLE; RAISE EXCEPTION 'FAIL 1b: no fit without an opportunity'; END IF;
  RESET ROLE;

  -- 2. They add coach, with the specialization and the category asked for, open: specialization, category and
  --    availability all match, from the SECOND role (the main one is a player, open to play only).
  INSERT INTO public.profile_extra_roles (profile_id, role, coach_specialization, coaching_categories, open)
    VALUES (pl, 'coach', oc.pos, ARRAY[CASE oc.team WHEN 'Men' THEN 'adult_men' ELSE 'adult_women' END], true);
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(oc.club_id, pl, oc.team, NULL, oc.id);
  RESET ROLE;
  IF (f.components->>'position_match')::numeric <> 1 OR (f.components->>'gender_match')::numeric <> 1
     OR (f.components->>'availability')::numeric <> 1 OR f.components->>'candidate_position' <> oc.pos OR f.score <> 0.70 THEN
    RAISE EXCEPTION 'FAIL 2: %', to_jsonb(f); END IF;

  -- 3. The second role's own open flag decides: off there, on in the main role = not available to coach.
  UPDATE public.profile_extra_roles SET open = false WHERE profile_id = pl;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(oc.club_id, pl, oc.team, NULL, oc.id);
  RESET ROLE;
  IF (f.components->>'availability')::numeric <> 0 THEN RAISE EXCEPTION 'FAIL 3: %', to_jsonb(f); END IF;

  -- 4. Removed: grey and not applicable again, so no badge can come back anywhere.
  UPDATE public.profile_extra_roles SET removed_at = now() WHERE profile_id = pl;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(oc.club_id, pl, oc.team, NULL, oc.id);
  IF f.state IS DISTINCT FROM 'grey' OR (f.components->>'not_applicable')::boolean IS NOT TRUE THEN
    RESET ROLE; RAISE EXCEPTION 'FAIL 4: fit after the role was removed: %', to_jsonb(f); END IF;
  SELECT count(*) INTO n FROM public.compute_club_fit_batch(oc.club_id, ARRAY[pl, co], oc.team, NULL, oc.id) b WHERE b.state <> 'grey' AND b.player_id = pl;
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 4b: the batch gives a badge for a removed role'; END IF;

  -- 5. A COACH who adds player, on a player opportunity: position and category from the player role,
  --    and a category of the other side caps to grey as for any player.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', op.club_id, 'role', 'authenticated')::text, true);
  INSERT INTO public.profile_extra_roles (profile_id, role, "position", secondary_position, playing_category, open)
    VALUES (co, 'player', op.pos, NULL, CASE op.team WHEN 'Men' THEN 'adult_men' ELSE 'adult_women' END, true);
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(op.club_id, co, op.team, NULL, op.id);
  RESET ROLE;
  IF (f.components->>'position_match')::numeric <> 1 OR (f.components->>'gender_match')::numeric <> 1
     OR (f.components->>'availability')::numeric <> 1 OR f.components->>'candidate_position' <> op.pos OR f.score <> 0.70 THEN
    RAISE EXCEPTION 'FAIL 5a: %', to_jsonb(f); END IF;
  UPDATE public.profile_extra_roles SET playing_category = CASE op.team WHEN 'Men' THEN 'adult_women' ELSE 'adult_men' END WHERE profile_id = co;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(op.club_id, co, op.team, NULL, op.id);
  RESET ROLE;
  IF f.state <> 'grey' OR f.score > 0.39 THEN RAISE EXCEPTION 'FAIL 5b: %', to_jsonb(f); END IF;

  -- 6. The same coach on a COACHING opportunity is still read as a coach (main role), second role ignored.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', oc.club_id, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(oc.club_id, co, oc.team, NULL, oc.id);
  RESET ROLE;
  IF (f.components->>'availability')::numeric <> 1 OR f.components->>'candidate_position' = op.pos THEN RAISE EXCEPTION 'FAIL 6: %', to_jsonb(f); END IF;

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE EXCEPTION 'club fit second role: all ok';
END
$probe$;
ROLLBACK;
