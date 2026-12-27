-- Addresses already copied stay: they are the members' current ones.
BEGIN;
DROP TRIGGER IF EXISTS trg_sync_profile_email_from_auth ON auth.users;
DROP FUNCTION IF EXISTS public.sync_profile_email_from_auth();
COMMIT;
