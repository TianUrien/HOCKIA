-- Rollback: back to the "blocked or frozen minor" read rules.
ALTER POLICY "Anon can view active onboarded profiles" ON public.profiles
  USING (
    onboarding_completed = true
    AND COALESCE(is_test_account, false) = false
    AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at)
  );

ALTER POLICY "Authenticated can view onboarded profiles" ON public.profiles
  USING (
    onboarding_completed = true
    AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at)
  );

ALTER POLICY "Clubs can view applicant player profiles" ON public.profiles
  USING (
    role = 'player'
    AND public.club_has_applicant((SELECT auth.uid()), id)
    AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at)
  );

ALTER POLICY "Publishers can view applications to their opportunities"
  ON public.opportunity_applications
  USING (
    EXISTS (
      SELECT 1 FROM public.opportunities o
       WHERE o.id = opportunity_applications.opportunity_id
         AND o.club_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1 FROM public.profiles ap
       WHERE ap.id = opportunity_applications.applicant_id
         AND NOT public.profile_is_hidden(ap.is_blocked, ap.frozen_minor_at)
    )
    AND NOT public.is_blocked_pair((SELECT auth.uid()), applicant_id)
  );

DROP FUNCTION IF EXISTS public.profile_id_is_uncontactable(uuid);
