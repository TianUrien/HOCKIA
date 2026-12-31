-- "EU passport or a visa": a third answer for an opportunity (founder
-- 2026-12-30, from a coach's feedback). Until now the club could only say
-- "an EU passport is required" or nothing, and many clubs need the right to
-- work, which a visa also gives.
--
--   answer                    eu_passport_required   work_visa_ok
--   any                       false                  false
--   EU passport or a visa     false                  true
--   EU passport only          true                   false
--
-- work_visa_ok never refuses anybody: visas are shown, never enforced (founder
-- 2026-09-26). So nothing that reads eu_passport_required changes: eligibility,
-- the audience of the notification, filters and suggestions treat the new
-- answer as "any", and the app asks the applicant to say which one they have.
--
-- Both true is not an answer. An installed app does not know the new column:
-- when it turns "EU passport required" on for an opportunity that said "or a
-- visa", the club has chosen "EU passport only", so the visa answer is cleared
-- for it instead of the save failing. When it sends false, or does not touch
-- it, the new answer stays.
--
-- Rollback: supabase/rollbacks/20270121100000_opportunity_work_visa_ok.down.sql
-- Probe: supabase/tests/security/opportunity_work_visa_ok.probe.sql

ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS work_visa_ok boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.opportunities.work_visa_ok IS
  'The club accepts an EU passport or a visa to work. Shown, never enforced. Never true together with eu_passport_required.';

CREATE OR REPLACE FUNCTION public.opportunity_passport_answer_is_one()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Only the old shape: the passport rule was just turned on and the visa answer was not sent with it.
  IF NEW.eu_passport_required AND NEW.work_visa_ok
     AND NOT OLD.eu_passport_required AND OLD.work_visa_ok THEN
    NEW.work_visa_ok := false;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.opportunity_passport_answer_is_one() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS opportunity_passport_answer_is_one ON public.opportunities;
CREATE TRIGGER opportunity_passport_answer_is_one
  BEFORE UPDATE OF eu_passport_required ON public.opportunities
  FOR EACH ROW
  EXECUTE FUNCTION public.opportunity_passport_answer_is_one();

ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_passport_answer_is_one
  CHECK (NOT (eu_passport_required AND work_visa_ok));
