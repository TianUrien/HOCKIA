-- Probe: "EU passport or a visa" (20270121100000). Run against staging after
-- the migration. Rolled back. Expected: "work visa ok: all ok".
BEGIN;
DO $t$
DECLARE v_id uuid; v_eu boolean; v_visa boolean;
BEGIN
  IF has_function_privilege('authenticated', 'public.opportunity_passport_answer_is_one()', 'execute')
     OR has_function_privilege('anon', 'public.opportunity_passport_answer_is_one()', 'execute') THEN
    RAISE EXCEPTION 'FAIL: the trigger function can be called directly';
  END IF;
  IF EXISTS (SELECT 1 FROM opportunities WHERE work_visa_ok) IS NULL THEN RAISE EXCEPTION 'FAIL: no column'; END IF;
  IF EXISTS (SELECT 1 FROM opportunities WHERE eu_passport_required AND work_visa_ok) THEN RAISE EXCEPTION 'FAIL: both true exists'; END IF;

  -- A closed or draft opportunity, so nothing is announced by the changes below.
  SELECT id INTO v_id FROM opportunities WHERE status IN ('draft', 'closed') ORDER BY created_at DESC LIMIT 1;
  IF v_id IS NULL THEN RAISE EXCEPTION 'FAIL: no draft or closed opportunity to try on'; END IF;
  UPDATE opportunities SET eu_passport_required = false, work_visa_ok = false WHERE id = v_id;

  -- The three answers save.
  UPDATE opportunities SET work_visa_ok = true WHERE id = v_id;
  UPDATE opportunities SET eu_passport_required = false, work_visa_ok = true WHERE id = v_id;
  UPDATE opportunities SET eu_passport_required = true, work_visa_ok = false WHERE id = v_id;
  SELECT eu_passport_required, work_visa_ok INTO v_eu, v_visa FROM opportunities WHERE id = v_id;
  IF NOT v_eu OR v_visa THEN RAISE EXCEPTION 'FAIL: EU only did not save'; END IF;
  UPDATE opportunities SET eu_passport_required = false, work_visa_ok = true WHERE id = v_id;

  -- Both true is refused, in one statement or in two.
  BEGIN
    UPDATE opportunities SET eu_passport_required = true, work_visa_ok = true WHERE id = v_id;
    -- From "or a visa" this is the old app's shape too, and it becomes EU only; so try from "any".
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE opportunities SET eu_passport_required = false, work_visa_ok = false WHERE id = v_id;
  BEGIN
    UPDATE opportunities SET eu_passport_required = true, work_visa_ok = true WHERE id = v_id;
    RAISE EXCEPTION 'FAIL: both true was saved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE opportunities SET eu_passport_required = true WHERE id = v_id;
  BEGIN
    UPDATE opportunities SET work_visa_ok = true WHERE id = v_id;
    RAISE EXCEPTION 'FAIL: visa was added to EU only';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- An installed app: it sends eu_passport_required and every other field it knows, never work_visa_ok.
  UPDATE opportunities SET eu_passport_required = false, work_visa_ok = true WHERE id = v_id;
  UPDATE opportunities SET eu_passport_required = false, title = title WHERE id = v_id;
  IF NOT (SELECT work_visa_ok FROM opportunities WHERE id = v_id) THEN RAISE EXCEPTION 'FAIL: an old app erased the visa answer'; END IF;
  UPDATE opportunities SET eu_passport_required = true, title = title WHERE id = v_id;
  SELECT eu_passport_required, work_visa_ok INTO v_eu, v_visa FROM opportunities WHERE id = v_id;
  IF NOT v_eu OR v_visa THEN RAISE EXCEPTION 'FAIL: an old app could not turn the passport rule on'; END IF;
  -- And off again: it stays "any", the visa answer does not come back by itself.
  UPDATE opportunities SET eu_passport_required = false, title = title WHERE id = v_id;
  IF (SELECT work_visa_ok FROM opportunities WHERE id = v_id) THEN RAISE EXCEPTION 'FAIL: the visa answer came back'; END IF;

  -- Nobody is refused by the new answer: eligibility reads only eu_passport_required.
  IF position('work_visa_ok' IN pg_get_functiondef('public.check_application_eligibility'::regproc)) > 0 THEN
    RAISE EXCEPTION 'FAIL: eligibility reads the visa answer';
  END IF;
  RAISE NOTICE 'work visa ok: all ok';
END;
$t$;
ROLLBACK;
