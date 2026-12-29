-- Scheduled jobs run by the scheduler only, and a brand's ambassador list
-- for that brand only.
--
-- 1. The nine jobs below prepare reminders, digests and daily snapshots. pg_cron
--    runs them as postgres, and no app and no edge function calls them, so
--    clients lose EXECUTE. Bodies are untouched.
-- 2. get_brand_ambassadors answers the brand's owner and administrators; anyone
--    else gets an empty list, which installed apps already handle. It leaves out
--    hidden profiles, as get_brand_ambassadors_public does.
-- 3. The table shows accepted partnerships to everyone, and an invitation only to
--    its two sides. The apps read it directly for accepted ones only.
--
-- Rollback: supabase/rollbacks/20270117100000_internal_jobs_closed.down.sql
-- Probe: supabase/tests/security/internal_jobs_closed.probe.sql

REVOKE ALL ON FUNCTION public.enqueue_application_digests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_application_digests() TO service_role;
REVOKE ALL ON FUNCTION public.enqueue_application_status_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_application_status_emails() TO service_role;
REVOKE ALL ON FUNCTION public.enqueue_message_digests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_message_digests() TO service_role;
REVOKE ALL ON FUNCTION public.enqueue_onboarding_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_onboarding_reminders() TO service_role;
REVOKE ALL ON FUNCTION public.enqueue_profile_view_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_profile_view_emails() TO service_role;
REVOKE ALL ON FUNCTION public.enqueue_reference_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_reference_reminders() TO service_role;
REVOKE ALL ON FUNCTION public.send_profile_view_notifications(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_profile_view_notifications(integer, integer) TO service_role;
REVOKE ALL ON FUNCTION public.snapshot_product_health_score() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.snapshot_product_health_score() TO service_role;
REVOKE ALL ON FUNCTION public.snapshot_publisher_responsiveness() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.snapshot_publisher_responsiveness() TO service_role;

CREATE OR REPLACE FUNCTION public.get_brand_ambassadors(p_brand_id uuid, p_status text DEFAULT NULL, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total BIGINT;
  v_ambassadors JSONB;
BEGIN
  -- The brand's own list. Anyone else gets an empty one; the public page has get_brand_ambassadors_public.
  IF NOT (public.is_platform_admin() OR EXISTS (
    SELECT 1 FROM brands b WHERE b.id = p_brand_id AND b.profile_id = auth.uid()
  )) THEN
    RETURN jsonb_build_object('ambassadors', '[]'::jsonb, 'total', 0);
  END IF;

  SELECT COUNT(*) INTO v_total
  FROM brand_ambassadors ba
  JOIN profiles p ON p.id = ba.player_id
  WHERE ba.brand_id = p_brand_id
    AND (p_status IS NULL OR ba.status = p_status)
    AND NOT public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since);

  SELECT COALESCE(jsonb_agg(row_data ORDER BY added_at DESC), '[]'::jsonb)
  INTO v_ambassadors
  FROM (
    SELECT
      jsonb_build_object(
        'id', ba.id,
        'player_id', p.id,
        'full_name', p.full_name,
        'avatar_url', p.avatar_url,
        'role', p.role,
        'position', p.position,
        'base_location', p.base_location,
        'current_club', p.current_club,
        'status', ba.status,
        'added_at', ba.created_at,
        'responded_at', ba.responded_at
      ) AS row_data,
      ba.created_at AS added_at
    FROM brand_ambassadors ba
    JOIN profiles p ON p.id = ba.player_id
    WHERE ba.brand_id = p_brand_id
      AND (p_status IS NULL OR ba.status = p_status)
      AND NOT public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since)
    ORDER BY ba.created_at DESC
    LIMIT LEAST(p_limit, 50)
    OFFSET p_offset
  ) sub;

  RETURN jsonb_build_object(
    'ambassadors', v_ambassadors,
    'total', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_brand_ambassadors(uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_brand_ambassadors(uuid, text, integer, integer) TO authenticated, service_role;

DROP POLICY IF EXISTS brand_ambassadors_select ON public.brand_ambassadors;
CREATE POLICY brand_ambassadors_select ON public.brand_ambassadors
  FOR SELECT USING (
    status = 'accepted'
    OR player_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.brands b WHERE b.id = brand_id AND b.profile_id = (SELECT auth.uid()))
    OR (SELECT public.is_platform_admin())
  );
