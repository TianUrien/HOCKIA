-- Hockia AI feedback: one more reason, "offensive".
--
-- Google Play asks for a way to report an offensive AI answer inside the app,
-- and Legal wants it in Android 1.31 (founder approved 2026-12-24, fault 74).
-- The reason check allowed only wrong, not_asked, vague and other, so saving
-- the new value would fail. Additive: every value an installed app sends is
-- still accepted. This must be on production BEFORE an app that offers the
-- reason reaches members.

SET search_path = public;

DO $$
DECLARE
  c record;
BEGIN
  -- The original check was written inline, so its name was generated. Drop
  -- whichever check on "reason" lists the old values.
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
     WHERE con.conrelid = 'public.hockia_ai_feedback'::regclass
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%not_asked%'
  LOOP
    EXECUTE format('ALTER TABLE public.hockia_ai_feedback DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.hockia_ai_feedback
  ADD CONSTRAINT hockia_ai_feedback_reason_check
  CHECK (reason IN ('wrong', 'not_asked', 'vague', 'offensive', 'other'));
