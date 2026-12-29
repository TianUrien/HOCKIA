-- A member's account email, contact email and date of birth are read by their
-- owner only (founder 2026-12-25: closed at the beginning of January 2027).
--
-- Owners read their own row through profiles_self, which runs as its owner.
-- Others get contact_email_masked and a server-computed age, as today. Server
-- functions read as service_role and are not affected. Finishes the closure
-- that 20260707230000 had undone for the apps of July.
--
-- Writing is untouched here: a date of birth goes through
-- declare_date_of_birth and its triggers already refuse a second one.
--
-- Needs 20261209100000 (profiles_self as its owner).
-- Rollback: supabase/rollbacks/20270118100000_private_profile_columns.down.sql
-- Probe: supabase/tests/security/owner_reads_survive_grant_closure.probe.sql

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.profiles_self'::regclass AND 'security_invoker=false' = ANY (reloptions)) THEN
    RAISE EXCEPTION 'profiles_self does not run as its owner: members would lose their own profile';
  END IF;
END $$;

REVOKE SELECT (email, contact_email, date_of_birth) ON public.profiles FROM PUBLIC, anon, authenticated;

-- A column revoke does nothing against a grant on the whole table: check it.
DO $$
DECLARE c text; r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH c IN ARRAY ARRAY['email', 'contact_email', 'date_of_birth'] LOOP
      IF has_column_privilege(r, 'public.profiles', c, 'SELECT') THEN RAISE EXCEPTION '% still reads profiles.%', r, c; END IF;
    END LOOP;
  END LOOP;
END $$;
