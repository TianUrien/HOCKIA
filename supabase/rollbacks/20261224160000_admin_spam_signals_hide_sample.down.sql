-- Rollback for 20261224160000: the admin list returns the sample again.
DO $down$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = 'admin_get_spam_signals'
              AND p.prosrc LIKE '%NULL::text AS sample_text%'
  LOOP
    EXECUTE replace(pg_get_functiondef(r.oid), 'NULL::text AS sample_text',
      'CASE WHEN s.kind = ''repeated_first_message'' THEN s.sample_text END AS sample_text');
  END LOOP;
END
$down$;
