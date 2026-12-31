-- Probe for 20270124100000: fit for a coaching opportunity.
-- Run on STAGING only via execute_sql, as one statement batch. It changes one
-- coach's facts inside a transaction, rolled back by the final RAISE.
-- Pass = the message is "club fit coach kind: all ok".
BEGIN;
DO $probe$
DECLARE
  o record; k uuid; f record; v_other text;
BEGIN
  SELECT op.id, op.club_id, op.position::text AS pos, op.gender::text AS team INTO o
    FROM public.opportunities op JOIN public.profiles c ON c.id = op.club_id
   WHERE op.opportunity_type = 'coach' AND op.position IS NOT NULL AND op.gender::text IN ('Men', 'Women')
     AND public.is_recruiter(op.club_id)
   ORDER BY (c.is_test_account IS TRUE) DESC, op.created_at DESC LIMIT 1;
  SELECT id INTO k FROM public.profiles WHERE role = 'coach' AND id <> o.club_id
   ORDER BY (is_test_account IS TRUE) DESC, created_at LIMIT 1;
  IF o.id IS NULL OR k IS NULL THEN RAISE EXCEPTION 'FAIL: nothing to try on'; END IF;
  -- A main specialization that is not the one asked for, to try the others.
  v_other := CASE WHEN o.pos = 'head_coach' THEN 'assistant_coach' ELSE 'head_coach' END;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', o.club_id, 'role', 'authenticated')::text, true);

  -- 1. Coaches the team's category, has the specialization, open to coach, no club: 0.225 + 0.225 + 0.25.
  UPDATE public.profiles SET coach_specialization = CASE WHEN o.pos = 'other_coach' THEN 'other' ELSE o.pos END,
         coach_specialization_custom = CASE WHEN o.pos = 'other_coach' THEN 'Probe' END,
         coach_other_specializations = '{}', coaching_categories = ARRAY[CASE o.team WHEN 'Men' THEN 'adult_men' ELSE 'adult_women' END],
         current_world_club_id = NULL, open_to_coach = TRUE, open_to_opportunities = FALSE WHERE id = k;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(o.club_id, k, o.team, NULL, o.id);
  RESET ROLE;
  IF (f.components->>'gender_match')::numeric <> 1 OR (f.components->>'position_match')::numeric <> 1 OR f.score <> 0.70 OR f.state <> 'green' THEN
    RAISE EXCEPTION 'FAIL 1: %', to_jsonb(f); END IF;

  -- 2. 'any' takes every team.
  UPDATE public.profiles SET coaching_categories = '{any}' WHERE id = k;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(o.club_id, k, o.team, NULL, o.id);
  RESET ROLE;
  IF (f.components->>'gender_match')::numeric <> 1 THEN RAISE EXCEPTION 'FAIL 2: %', to_jsonb(f); END IF;

  -- 3. Coaches the other side only: no category points, and no cap to grey.
  UPDATE public.profiles SET coaching_categories = ARRAY[CASE o.team WHEN 'Men' THEN 'adult_women' ELSE 'adult_men' END] WHERE id = k;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(o.club_id, k, o.team, NULL, o.id);
  RESET ROLE;
  IF (f.components->>'gender_match')::numeric <> 0 OR f.score <> 0.475 OR f.state <> 'yellow' THEN RAISE EXCEPTION 'FAIL 3: %', to_jsonb(f); END IF;

  -- 4. No categories on the profile: the same, no points and no cap.
  UPDATE public.profiles SET coaching_categories = NULL WHERE id = k;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(o.club_id, k, o.team, NULL, o.id);
  RESET ROLE;
  IF (f.components->>'gender_match')::numeric <> 0 OR f.score <> 0.475 THEN RAISE EXCEPTION 'FAIL 4: %', to_jsonb(f); END IF;

  -- 5. The specialization asked for is one of the others: half, and never "Strong".
  IF o.pos <> 'other_coach' THEN
    UPDATE public.profiles SET coach_specialization = v_other, coach_specialization_custom = NULL,
           coach_other_specializations = ARRAY[o.pos], coaching_categories = '{any}' WHERE id = k;
    SET LOCAL ROLE authenticated;
    SELECT * INTO f FROM public.compute_club_fit(o.club_id, k, o.team, NULL, o.id);
    RESET ROLE;
    IF (f.components->>'position_match')::numeric <> 0.5 OR f.components->>'candidate_secondary_position' <> o.pos
       OR f.components->>'candidate_position' <> v_other OR f.score <> 0.575 THEN RAISE EXCEPTION 'FAIL 5: %', to_jsonb(f); END IF;
  END IF;

  -- 6. Not open to coach: the availability points go.
  UPDATE public.profiles SET open_to_coach = FALSE WHERE id = k;
  SET LOCAL ROLE authenticated;
  SELECT * INTO f FROM public.compute_club_fit(o.club_id, k, o.team, NULL, o.id);
  RESET ROLE;
  IF (f.components->>'availability')::numeric <> 0 THEN RAISE EXCEPTION 'FAIL 6: %', to_jsonb(f); END IF;

  -- 7. Somebody who is not the owner gets no row; neither does a signed-out caller.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', k, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  IF EXISTS (SELECT 1 FROM public.compute_club_fit(o.club_id, k, o.team, NULL, o.id)) THEN RESET ROLE; RAISE EXCEPTION 'FAIL 7: fit shown to somebody else'; END IF;
  RESET ROLE;
  IF has_function_privilege('anon', 'public.compute_club_fit(uuid, uuid, text, text, uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL 7: anon can call it'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);

  RAISE EXCEPTION 'club fit coach kind: all ok';
END
$probe$;
ROLLBACK;
