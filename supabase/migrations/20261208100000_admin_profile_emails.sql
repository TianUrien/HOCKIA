-- Admin read path for account emails (prerequisite for closing the
-- profiles.email column grant).
--
-- Today `authenticated` holds SELECT on profiles.email, so any signed-in
-- member can read other members' account emails through PostgREST. The only
-- client read of another member's email is the admin claim review queue,
-- which embeds profiles(email). This function gives that screen an
-- admin-only path, so the column grant can be revoked afterwards without
-- breaking it. The revoke itself is a separate, later migration: it must
-- wait until the minimum native app version no longer depends on the grant.
--
-- Emails are returned only to platform admins. Hidden (blocked or frozen)
-- accounts are included on purpose: reviewing them is the admin's job.
--
-- Rollback: supabase/rollbacks/20261208100000_admin_profile_emails.down.sql
-- Probe: supabase/tests/security/admin_profile_emails.probe.sql
CREATE OR REPLACE FUNCTION public.admin_get_profile_emails(p_ids uuid[])
RETURNS TABLE (profile_id uuid, email text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_ids) > 200 THEN
    RAISE EXCEPTION 'too many ids (max 200)';
  END IF;

  RETURN QUERY
    SELECT p.id, p.email
      FROM public.profiles p
     WHERE p.id = ANY (p_ids);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_profile_emails(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_profile_emails(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.admin_get_profile_emails(uuid[]) IS
  'Platform admins only: account emails for up to 200 profile ids. Replaces direct reads of profiles.email from admin screens.';
