-- Rollback for 20261209100000_owner_reads_survive_grant_closure.sql.
--
-- Only safe while `authenticated` still holds column SELECT on
-- profiles.date_of_birth and profiles.email. If the closing revoke has been
-- applied, re-grant those columns first, or every signed-in member loses
-- their own profile.
--
-- The grants on profiles_pending_country_review are not restored: nothing
-- reads the view and it exposes account emails.

BEGIN;

ALTER VIEW public.profiles_self SET (security_invoker = true);

ALTER FUNCTION public.get_top_community_members(text, integer, text, boolean)
  SECURITY INVOKER;

COMMIT;
