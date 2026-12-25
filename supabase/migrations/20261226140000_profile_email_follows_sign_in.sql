-- The profile's email follows the account's email.
--
-- "Change email" in Settings changes the sign-in account (auth.users) once the
-- member opens the link. Nothing copied the new address to profiles.email, and
-- every email we send reads the profile: that member would have kept getting mail
-- at the old address. It is also how a member who had none (Apple can sign a
-- person in without one) gets theirs. On the server, so the installed apps need
-- nothing new. Production on 2026-12-25: 0 profiles out of step.
--
-- A problem here never blocks the member's own change: it is logged and the
-- account keeps its new email.
SET search_path = public;

CREATE OR REPLACE FUNCTION public.sync_profile_email_from_auth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
     SET email = coalesce(NEW.email, '')
   WHERE id = NEW.id AND email IS DISTINCT FROM coalesce(NEW.email, '');
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sync_profile_email_from_auth: profile % not updated (%)', NEW.id, SQLSTATE;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_profile_email_from_auth() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_profile_email_from_auth ON auth.users;
CREATE TRIGGER trg_sync_profile_email_from_auth
  AFTER UPDATE ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION public.sync_profile_email_from_auth();
