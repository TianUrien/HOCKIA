-- ============================================================================
-- Admin spam signals: stop returning the member's message sample
-- ============================================================================
-- spam_signals.sample_text holds the text of a first message that was sent
-- to many people. The admin page showed it. Legal (2026-12-24): it must not
-- be shown until the Privacy Policy explains the sample, and then only one
-- at a time with each opening logged. Founder approved hiding it now.
--
-- admin_get_spam_signals keeps its shape (the key `sample_text` stays, so a
-- web bundle loaded before this change keeps working) and always answers
-- NULL for it. Nothing is deleted: the stored samples and the detection that
-- writes them are untouched.
--
-- Rewritten in place from the live definition; definer, search_path and
-- grants are kept.
-- Rollback: supabase/rollbacks/20261224160000_admin_spam_signals_hide_sample.down.sql
-- ============================================================================

DO $mig$
DECLARE
  c_old constant text := 'CASE WHEN s.kind = ''repeated_first_message'' THEN s.sample_text END AS sample_text';
  c_new constant text := 'NULL::text AS sample_text';
  r record;
  v_done int := 0;
BEGIN
  FOR r IN
    SELECT p.oid, p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'admin_get_spam_signals'
  LOOP
    IF position(c_old in r.prosrc) > 0 THEN
      EXECUTE replace(pg_get_functiondef(r.oid), c_old, c_new);
    END IF;
    v_done := v_done + 1;
  END LOOP;

  IF v_done <> 1 THEN
    RAISE EXCEPTION 'expected one admin_get_spam_signals, found %', v_done;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'admin_get_spam_signals'
       AND (p.prosrc LIKE '%s.sample_text%' OR p.prosrc NOT LIKE '%NULL::text AS sample_text%')
  ) THEN
    RAISE EXCEPTION 'admin_get_spam_signals still returns the sample';
  END IF;
END
$mig$;
