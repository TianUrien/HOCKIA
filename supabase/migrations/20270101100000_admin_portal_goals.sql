-- New admin portal, slice B: the charts of the "Objetivos" page.
--
-- The headline of three goals (signings, answers in 14 days, back in week 4)
-- comes from admin_get_today(), the same answer Hoy shows, so the two pages
-- cannot disagree. This function adds what only Objetivos draws: the path to
-- a signing, the months behind two of the goals, and the fourth goal
-- (clubs and coaches who publish in two different months).
--
-- Built on admin_base_members and admin_base_applications. Each block is
-- calculated on its own; one that fails is returned as null. No names.
--
-- A month is sent with its two raw numbers. The page decides what to show:
-- under 30 cases there is no rate.

CREATE OR REPLACE FUNCTION public.admin_get_goals()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
  v_path jsonb; v_answers jsonb; v_return jsonb; v_publishers jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  -- The path to a signing. Shortlisted is today's status, not a history.
  BEGIN
    WITH apps AS MATERIALIZED (SELECT a.id, a.opportunity_id, a.status, a.signed_at FROM admin_base_applications() a)
    SELECT jsonb_build_object(
      'applications', (SELECT count(*) FROM apps),
      'shortlisted', (SELECT count(*) FROM apps WHERE status = 'shortlisted'),
      'offers_accepted', (SELECT count(*) FROM opportunity_offers f JOIN apps ON apps.id = f.application_id WHERE f.status = 'accepted'),
      'signed', (SELECT count(*) FROM apps WHERE signed_at IS NOT NULL),
      -- Where the opportunity is. The four nations are one country here, as in Usuarios.
      'countries', (SELECT count(DISTINCT CASE WHEN lower(btrim(o.location_country)) IN ('england', 'scotland', 'wales', 'northern ireland') THEN 'united kingdom'
                                               ELSE nullif(lower(btrim(o.location_country)), '') END)
                      FROM apps JOIN opportunities o ON o.id = apps.opportunity_id WHERE apps.signed_at IS NOT NULL)
    ) INTO v_path;
  EXCEPTION WHEN OTHERS THEN v_path := NULL;
  END;

  -- Answered within 14 days, by the month the application was sent. Only
  -- those whose 14 days are over count, as in the headline.
  BEGIN
    SELECT coalesce(jsonb_agg(jsonb_build_object('month', x.month, 'cases', x.cases, 'hits', x.hits,
                                                 'complete', (x.month + interval '1 month')::date + 14 <= v_today) ORDER BY x.month), '[]')
      INTO v_answers
      FROM (
        SELECT date_trunc('month', a.applied_at)::date AS month, count(*) AS cases,
               count(*) FILTER (WHERE a.answered_at <= a.applied_at + interval '14 days') AS hits
          FROM admin_base_applications() a
         WHERE a.applied_at < v_today - 14 AND a.applied_at >= date_trunc('month', v_today) - interval '6 months'
         GROUP BY 1
      ) x;
  EXCEPTION WHEN OTHERS THEN v_answers := NULL;
  END;

  -- Opened Hockia on days 21 to 27 after joining, by month of joining.
  BEGIN
    SELECT coalesce(jsonb_agg(jsonb_build_object('month', x.month, 'cases', x.cases, 'hits', x.hits, 'complete', x.cases = x.joined) ORDER BY x.month), '[]')
      INTO v_return
      FROM (
        SELECT date_trunc('month', m.joined_at)::date AS month, count(*) AS joined,
               count(*) FILTER (WHERE m.joined_at::date + 27 < v_today) AS cases,
               count(*) FILTER (WHERE m.joined_at::date + 27 < v_today AND EXISTS (
                 SELECT 1 FROM user_engagement_daily d
                  WHERE d.user_id = m.id AND d.date BETWEEN m.joined_at::date + 21 AND m.joined_at::date + 27)) AS hits
          FROM admin_base_members() m
         WHERE m.joined_at >= date_trunc('month', v_today) - interval '6 months'
         GROUP BY 1
      ) x
     WHERE x.cases > 0;
  EXCEPTION WHEN OTHERS THEN v_return := NULL;
  END;

  -- Clubs and coaches by the months they published in. Twice in one month is
  -- one month. Not counted: test, blocked and frozen accounts, and
  -- opportunities we removed.
  BEGIN
    WITH published AS MATERIALIZED (
      -- The first time it was published: published_at is written again each
      -- time a closed opportunity reopens, and would move past months.
      SELECT DISTINCT o.club_id, date_trunc('month', timezone('utc', coalesce(f.first_published_at, o.published_at)))::date AS month
        FROM opportunities o JOIN profiles p ON p.id = o.club_id
        LEFT JOIN opportunity_first_publications f ON f.opportunity_id = o.id
       WHERE p.role IN ('club', 'coach')
         AND NOT coalesce(p.is_test_account, false) AND NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL
         AND coalesce(f.first_published_at, o.published_at) IS NOT NULL AND o.status IN ('open', 'closed') AND o.taken_down_at IS NULL
    ),
    per AS (SELECT club_id, count(*) AS months FROM published GROUP BY club_id)
    SELECT jsonb_build_object(
      'goal', 20,
      'twice', (SELECT count(*) FROM per WHERE months >= 2),
      'once', (SELECT count(*) FROM per WHERE months = 1),
      'months', (SELECT jsonb_agg(jsonb_build_object('month', g.month::date, 'n', (SELECT count(*) FROM published b WHERE b.month = g.month::date)) ORDER BY g.month)
                   FROM generate_series(date_trunc('month', v_today) - interval '5 months', date_trunc('month', v_today), interval '1 month') g(month))
    ) INTO v_publishers;
  EXCEPTION WHEN OTHERS THEN v_publishers := NULL;
  END;

  RETURN jsonb_build_object('today', v_today, 'path', v_path, 'answers', v_answers, 'return', v_return, 'publishers', v_publishers);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_goals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_goals() TO authenticated;

COMMENT ON FUNCTION public.admin_get_goals() IS
  'New admin portal, Objetivos page: charts and the publishing goal. Admin only. Headlines shared with Hoy come from admin_get_today.';
