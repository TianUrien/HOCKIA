-- Rollback for 20261203210000_cohort_retention_index.sql: restores
-- admin_get_signup_cohort_retention() as left by 20260828140000 and drops the
-- index on events (user_id, created_at).

CREATE OR REPLACE FUNCTION public.admin_get_signup_cohort_retention(p_weeks integer DEFAULT 12)
RETURNS TABLE (
  cohort_week date,
  acquisition_source text,
  signups integer,
  week2_returners integer,
  week2_pct numeric
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN QUERY
  WITH cohort AS (
    SELECT p.id,
           date_trunc('week', p.created_at)::date AS wk,
           COALESCE(NULLIF(sa.first_source, ''), NULLIF(p.acquisition_source, ''), 'unknown') AS src,
           p.created_at
    FROM profiles p
    LEFT JOIN signup_attribution sa ON sa.user_id = p.id
    WHERE COALESCE(p.is_test_account, false) = false
      AND p.created_at >= date_trunc('week', timezone('utc', now()))
                          - make_interval(weeks => GREATEST(1, LEAST(p_weeks, 52)))
  )
  SELECT c.wk,
         c.src,
         count(*)::int,
         count(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM events e
           WHERE e.user_id = c.id
             AND e.created_at >= c.created_at + interval '7 days'
             AND e.created_at <  c.created_at + interval '14 days'
         ))::int,
         round(100.0 * count(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM events e
           WHERE e.user_id = c.id
             AND e.created_at >= c.created_at + interval '7 days'
             AND e.created_at <  c.created_at + interval '14 days'
         )) / count(*), 1)
  FROM cohort c
  GROUP BY c.wk, c.src
  ORDER BY c.wk DESC, c.src;
END;
$function$;

DROP INDEX IF EXISTS public.events_user_created_idx;
