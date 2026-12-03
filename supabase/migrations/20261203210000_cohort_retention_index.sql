-- Signup cohort retention: stop timing out.
--
-- admin_get_signup_cohort_retention() asks, for every member who signed up in
-- the last N weeks, whether they have an event between day 7 and day 14 after
-- signup. events had an index on user_id and one on created_at but none on
-- both, so the planner walked events_created_at_idx over the whole 7-day
-- window (every member's events) and filtered by user afterwards. The same
-- EXISTS was also written twice (count and percentage), so it ran twice per
-- member. Measured 2026-12-03: 6.3 s on staging for 7 members (statement
-- timeout for authenticated is 8 s, the admin panel fails), 4 s on
-- production for 196 members and growing with both signups and activity.
--
-- Two changes, same signature, return type, grants and results:
--   1. index events (user_id, created_at): one short range scan per member.
--   2. the EXISTS is computed once per member, in the cohort CTE.
--
-- The index is built without CONCURRENTLY (migrations run in a transaction):
-- events is under 500k rows on both projects, so writes to events wait about
-- a second while it builds.
--
-- Rollback: supabase/rollbacks/20261203210000_cohort_retention_index.down.sql

CREATE INDEX IF NOT EXISTS events_user_created_idx
  ON public.events (user_id, created_at);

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
    SELECT date_trunc('week', p.created_at)::date AS wk,
           COALESCE(NULLIF(sa.first_source, ''), NULLIF(p.acquisition_source, ''), 'unknown') AS src,
           EXISTS (
             SELECT 1 FROM events e
             WHERE e.user_id = p.id
               AND e.created_at >= p.created_at + interval '7 days'
               AND e.created_at <  p.created_at + interval '14 days'
           ) AS returned
    FROM profiles p
    LEFT JOIN signup_attribution sa ON sa.user_id = p.id
    WHERE COALESCE(p.is_test_account, false) = false
      AND p.created_at >= date_trunc('week', timezone('utc', now()))
                          - make_interval(weeks => GREATEST(1, LEAST(p_weeks, 52)))
  )
  SELECT c.wk,
         c.src,
         count(*)::int,
         count(*) FILTER (WHERE c.returned)::int,
         round(100.0 * count(*) FILTER (WHERE c.returned) / count(*), 1)
  FROM cohort c
  GROUP BY c.wk, c.src
  ORDER BY c.wk DESC, c.src;
END;
$function$;
