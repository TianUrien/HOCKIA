-- ============================================================================
-- Profiles without a birth date are hidden once their 14 days are over
-- ============================================================================
-- Founder decision 2026-12-23: a player, coach or umpire who has not given a
-- birth date 14 days after being asked is hidden from visitors until they
-- give it. The owner still signs in, sees the birth date step and becomes
-- visible again the moment the date is saved (confirm_date_of_birth clears
-- dob_required_since).
--
-- Since July these accounts were already out of discovery and contact
-- (profile_is_uncontactable in 12 functions). Their profile row was still
-- readable: the base SELECT policies only checked profile_is_hidden (admin
-- block or frozen minor). This migration moves the three base policies, and
-- the publisher's view of applications, to the stricter predicate.
--
-- Clubs and brands are never affected: the role check lives inside
-- profile_is_uncontactable.
--
-- ALTER POLICY, never DROP + CREATE: recreating a policy loses its TO role
-- (see operations.md, found 2026-12-23).
--
-- Installed apps (1.3.28 and later): a profile that cannot be read already
-- renders as unavailable, the same path an admin block takes.
-- ============================================================================

-- 1. By-id helper for policies on OTHER tables. Members hold column-level
--    SELECT on profiles without date_of_birth, so a policy sub-select that
--    names that column cannot run as the member; this reads it as definer
--    and returns only the yes/no that the missing row already reveals.
CREATE OR REPLACE FUNCTION public.profile_id_is_uncontactable(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT public.profile_is_uncontactable(
              p.is_blocked, p.frozen_minor_at, p.role,
              p.date_of_birth, p.dob_required_since)
       FROM public.profiles p
      WHERE p.id = p_profile_id),
    true)
$$;

REVOKE ALL ON FUNCTION public.profile_id_is_uncontactable(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_id_is_uncontactable(uuid) TO authenticated, service_role;

-- 2. Base read rules on profiles.
ALTER POLICY "Anon can view active onboarded profiles" ON public.profiles
  USING (
    onboarding_completed = true
    AND COALESCE(is_test_account, false) = false
    AND NOT public.profile_is_uncontactable(
          is_blocked, frozen_minor_at, role, date_of_birth, dob_required_since)
  );

ALTER POLICY "Authenticated can view onboarded profiles" ON public.profiles
  USING (
    onboarding_completed = true
    AND NOT public.profile_is_uncontactable(
          is_blocked, frozen_minor_at, role, date_of_birth, dob_required_since)
  );

ALTER POLICY "Clubs can view applicant player profiles" ON public.profiles
  USING (
    role = 'player'
    AND public.club_has_applicant((SELECT auth.uid()), id)
    AND NOT public.profile_is_uncontactable(
          is_blocked, frozen_minor_at, role, date_of_birth, dob_required_since)
  );

-- 3. A publisher's list of applications: an application from a hidden
--    applicant leaves the list (and the invoker-rights count in
--    fetch_club_opportunities_with_counts, which reads through these rules)
--    and comes back untouched when the date is given.
ALTER POLICY "Publishers can view applications to their opportunities"
  ON public.opportunity_applications
  USING (
    EXISTS (
      SELECT 1 FROM public.opportunities o
       WHERE o.id = opportunity_applications.opportunity_id
         AND o.club_id = (SELECT auth.uid())
    )
    AND NOT public.profile_id_is_uncontactable(applicant_id)
    AND NOT public.is_blocked_pair((SELECT auth.uid()), applicant_id)
  );

-- 4. Self-checks: the roles survived and every rule names the predicate.
DO $$
DECLARE
  v_bad text;
BEGIN
  SELECT string_agg(policyname, ', ') INTO v_bad
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'profiles'
     AND policyname IN ('Anon can view active onboarded profiles',
                        'Authenticated can view onboarded profiles',
                        'Clubs can view applicant player profiles')
     AND (qual NOT LIKE '%profile_is_uncontactable%'
          OR (policyname LIKE 'Anon%' AND roles::text <> '{anon}')
          OR (policyname NOT LIKE 'Anon%' AND roles::text <> '{authenticated}'));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'profiles read rules not as expected: %', v_bad;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'opportunity_applications'
       AND policyname = 'Publishers can view applications to their opportunities'
       AND roles::text = '{authenticated}'
       AND qual LIKE '%profile_id_is_uncontactable%'
  ) THEN
    RAISE EXCEPTION 'publisher applications rule not as expected';
  END IF;
END $$;
