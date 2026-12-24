-- Rollback of 20261224180000_hockia_ai_feedback_offensive_reason.
-- Rows saved with the new reason would break the old check, so they become
-- "other" first (their note, if any, is kept).

SET search_path = public;

UPDATE public.hockia_ai_feedback SET reason = 'other' WHERE reason = 'offensive';
ALTER TABLE public.hockia_ai_feedback DROP CONSTRAINT IF EXISTS hockia_ai_feedback_reason_check;
ALTER TABLE public.hockia_ai_feedback
  ADD CONSTRAINT hockia_ai_feedback_reason_check
  CHECK (reason IN ('wrong', 'not_asked', 'vague', 'other'));
