-- Admin › Opportunities: how applications end up, by status.
--
-- Founder request (2026-12-14): on the admin Opportunities page, show what
-- share of applicants are a fit, maybe, not a fit, without a reply and so on,
-- as a chart, using the page's existing filters.
--
-- admin_get_application_status_breakdown takes the same opportunity filters as
-- admin_get_opportunities (status, days, country, type, gender, has-apps) and
-- returns one row per application status with its count, across EVERY
-- opportunity that matches, not just the page being shown.
--
-- Fences:
--   * Admin only: is_platform_admin() first; EXECUTE for authenticated only.
--   * Hidden profiles: applicants who are admin-banned or frozen minors are not
--     counted (profile_is_hidden), per the standing invariant in CLAUDE.md.
--   * Read only, SECURITY DEFINER, search_path pinned.
--
-- Rollback: supabase/rollbacks/20261214120000_admin_application_status_breakdown.down.sql

SET search_path = public;

CREATE OR REPLACE FUNCTION public.admin_get_application_status_breakdown(
  p_status opportunity_status DEFAULT NULL,
  p_days integer DEFAULT NULL,
  p_country text DEFAULT NULL,
  p_opportunity_type opportunity_type DEFAULT NULL,
  p_gender text DEFAULT NULL,
  p_has_apps boolean DEFAULT NULL
)
RETURNS TABLE (
  status text,
  application_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  RETURN QUERY
  WITH matched AS (
    -- Same opportunity filter as admin_get_opportunities, so the chart and
    -- the table below it describe the same set of opportunities.
    SELECT o.id
    FROM opportunities o
    LEFT JOIN opportunity_applications oa ON oa.opportunity_id = o.id
    WHERE
      (p_status IS NULL OR o.status = p_status)
      AND (p_days IS NULL OR o.created_at > now() - (p_days || ' days')::INTERVAL)
      AND (p_country IS NULL OR o.location_country = p_country)
      AND (p_opportunity_type IS NULL OR o.opportunity_type = p_opportunity_type)
      AND (p_gender IS NULL OR o.gender = p_gender::opportunity_gender)
    GROUP BY o.id
    HAVING (p_has_apps IS NULL
            OR (p_has_apps = true AND COUNT(oa.id) > 0)
            OR (p_has_apps = false AND COUNT(oa.id) = 0))
  )
  SELECT oa.status::text, COUNT(*)::bigint
  FROM matched m
  JOIN opportunity_applications oa ON oa.opportunity_id = m.id
  JOIN profiles ap ON ap.id = oa.applicant_id
  WHERE NOT public.profile_is_hidden(ap.is_blocked, ap.frozen_minor_at)
  GROUP BY oa.status
  ORDER BY 2 DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_application_status_breakdown(opportunity_status, integer, text, opportunity_type, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_application_status_breakdown(opportunity_status, integer, text, opportunity_type, text, boolean) TO authenticated;

COMMENT ON FUNCTION public.admin_get_application_status_breakdown(opportunity_status, integer, text, opportunity_type, text, boolean) IS
  'Admin only. Application counts by status across opportunities matching the admin Opportunities filters. Hidden applicants excluded.';
