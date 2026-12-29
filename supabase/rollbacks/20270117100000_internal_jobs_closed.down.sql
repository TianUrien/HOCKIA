-- Undo 20270117100000: grants, the list's body (202603030100) and the policy as they were.
-- This opens the jobs to clients again; use it only if a scheduled job stops.
GRANT EXECUTE ON FUNCTION public.enqueue_application_digests() TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_application_status_emails() TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_message_digests() TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_onboarding_reminders() TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_profile_view_emails() TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_reference_reminders() TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.send_profile_view_notifications(integer, integer) TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.snapshot_product_health_score() TO PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.snapshot_publisher_responsiveness() TO PUBLIC, anon, authenticated, service_role;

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
  SELECT COUNT(*) INTO v_total
  FROM brand_ambassadors
  WHERE brand_id = p_brand_id
    AND (p_status IS NULL OR status = p_status);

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

GRANT EXECUTE ON FUNCTION public.get_brand_ambassadors(uuid, text, integer, integer) TO PUBLIC, anon, authenticated, service_role;

DROP POLICY IF EXISTS brand_ambassadors_select ON public.brand_ambassadors;
CREATE POLICY brand_ambassadors_select ON public.brand_ambassadors FOR SELECT USING (true);
