-- Clears the contact emails and phones still stored in opportunities.
-- IT CANNOT BE UNDONE, and no copy is kept (Legal, 2026-12-26). On production:
-- only with the founder's yes on the number of that day.
--
-- Nobody is notified and no date moves: an ordinary update of an opportunity
-- wakes notify-vacancy and the "published" notice, so the table's own triggers
-- stay off for this one statement, inside this transaction.
-- An opportunity with an open report or a held cover waits until it closes.

BEGIN;
SET LOCAL lock_timeout = '10s';

DO $$
DECLARE
  v_cleared integer;
  v_waiting integer;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.opportunities'::regclass AND NOT tgisinternal AND tgenabled <> 'O') THEN
    RAISE EXCEPTION 'A trigger on opportunities is switched off: turning them all back on would switch it on. Look first.';
  END IF;
  ALTER TABLE public.opportunities DISABLE TRIGGER USER;
  UPDATE public.opportunities o SET contact_email = NULL, contact_phone = NULL
   WHERE (o.contact_email IS NOT NULL OR o.contact_phone IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.user_reports r WHERE r.content_type = 'opportunity' AND r.content_id = o.id AND r.status IN ('pending', 'reviewed'))
     AND NOT EXISTS (SELECT 1 FROM public.file_holds h WHERE h.subject = 'opportunity_cover' AND h.subject_id = o.id AND h.state IN ('holding', 'held', 'releasing', 'waiting'));
  GET DIAGNOSTICS v_cleared = ROW_COUNT;
  ALTER TABLE public.opportunities ENABLE TRIGGER USER;
  SELECT count(*) INTO v_waiting FROM public.opportunities WHERE contact_email IS NOT NULL OR contact_phone IS NOT NULL;
  -- The count and the day, never the values.
  RAISE NOTICE 'Contact details cleared in % opportunities; % wait for an open case', v_cleared, v_waiting;
END $$;

COMMIT;
