-- Rollback of 20270121100000_opportunity_work_visa_ok.sql.
-- Opportunities that said "EU passport or a visa" read as "any" again, which is
-- how every reader of eu_passport_required already treats them. The answers
-- themselves are lost with the column: export them first if they matter
--   SELECT id FROM public.opportunities WHERE work_visa_ok;
ALTER TABLE public.opportunities DROP CONSTRAINT IF EXISTS opportunities_passport_answer_is_one;
DROP TRIGGER IF EXISTS opportunity_passport_answer_is_one ON public.opportunities;
DROP FUNCTION IF EXISTS public.opportunity_passport_answer_is_one();
ALTER TABLE public.opportunities DROP COLUMN IF EXISTS work_visa_ok;
