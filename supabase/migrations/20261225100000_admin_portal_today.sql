-- New admin portal, slice A: the base sets and the "Hoy" page.
--
-- The old portal had 32 sections whose numbers disagreed (five definitions of
-- "activated", three country rules, automatic expiries counted as answers).
-- From here every page of the new portal reads the same base sets, so a
-- number is the same wherever it shows:
--
--   admin_base_members()       finished sign-up, not blocked, not a frozen
--                              minor, not under 18, not a test account
--   admin_base_applications()  applicant and publisher not test; publisher is
--                              a club or a coach; with the time of the first
--                              ANSWER: a decision made by a person (never
--                              auto_expiry, never the applicant withdrawing)
--                              or a message from the publisher to the
--                              applicant after the application
--
-- Both are internal: no role may call them through the API. Only the
-- definer functions below (admin check inside) read them.
--
-- admin_get_today() returns everything the Hoy page shows. Each block is
-- calculated on its own, and a block that fails is returned as null, so the
-- page says "No se pudo calcular" on that card and the rest still works.
-- No names, no birth dates, no message text.
--
-- Needs opportunities.taken_down_at (20261223230000, the takedown change):
-- on production this goes after or together with that release.

CREATE OR REPLACE FUNCTION public.admin_base_members()
RETURNS TABLE (id uuid, role text, joined_at timestamptz, origin text, signup_platform text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- Origin and sign-up platform as the attribution report reads them
  -- (signup_attribution; profiles.acquisition_source is no longer written).
  SELECT p.id, p.role::text, coalesce(p.onboarding_completed_at, p.created_at),
         coalesce(nullif(sa.first_touch_source, ''), 'unknown'), sa.platform
  FROM profiles p
  LEFT JOIN signup_attribution sa ON sa.user_id = p.id
  WHERE p.onboarding_completed
    AND NOT coalesce(p.is_blocked, false)
    AND p.frozen_minor_at IS NULL
    AND NOT coalesce(p.is_test_account, false)
    -- Under 18 by their birth date. No birth date: counted (clubs and brands have none).
    AND (p.date_of_birth IS NULL OR p.date_of_birth <= (timezone('utc', now()))::date - interval '18 years')
$$;

REVOKE ALL ON FUNCTION public.admin_base_members() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_base_applications()
RETURNS TABLE (
  id uuid, opportunity_id uuid, applicant_id uuid, publisher_id uuid,
  applied_at timestamptz, status text, signed_at timestamptz,
  opportunity_open boolean, answered_at timestamptz, expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.opportunity_id, a.applicant_id, o.club_id,
         a.applied_at, a.status::text, a.signed_at,
         (o.status = 'open' AND o.taken_down_at IS NULL),
         LEAST(
           (SELECT min(h.created_at)
              FROM application_status_history h
             WHERE h.application_id = a.id
               AND h.changed_by IS NOT NULL
               AND h.changed_by <> a.applicant_id
               AND h.old_status IS DISTINCT FROM h.new_status
               AND coalesce(h.changed_via, '') NOT IN ('auto_expiry', 'recruiting_expiry', 'role_filled')),
           (SELECT min(m.sent_at)
              FROM conversations c
              JOIN messages m ON m.conversation_id = c.id
             WHERE m.sender_id = o.club_id
               AND m.sent_at >= a.applied_at
               AND ((c.participant_one_id = o.club_id AND c.participant_two_id = a.applicant_id)
                 OR (c.participant_one_id = a.applicant_id AND c.participant_two_id = o.club_id)))
         ),
         CASE WHEN s.launch_date IS NOT NULL AND coalesce(s.sweep_enabled, false)
              THEN GREATEST(a.applied_at, s.launch_date) + make_interval(days => s.expiry_days)
         END
  FROM opportunity_applications a
  JOIN opportunities o ON o.id = a.opportunity_id
  JOIN profiles pub ON pub.id = o.club_id
  JOIN profiles app ON app.id = a.applicant_id
  LEFT JOIN application_response_settings s ON true
  WHERE NOT coalesce(pub.is_test_account, false)
    AND NOT coalesce(app.is_test_account, false)
    AND pub.role IN ('club', 'coach')
$$;

REVOKE ALL ON FUNCTION public.admin_base_applications() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_today()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_today date := (timezone('utc', now()))::date;      -- the open day (UTC); blocks and windows end yesterday
  v_attention jsonb; v_answers jsonb; v_signings jsonb; v_return jsonb; v_growth jsonb; v_numbers jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  -- 1. What needs the founder's attention.
  BEGIN
    SELECT jsonb_build_object(
      'reports_pending', (SELECT count(*) FROM user_reports r WHERE r.status = 'pending'),
      'reports_oldest_at', (SELECT min(r.created_at) FROM user_reports r WHERE r.status = 'pending'),
      'expiring', (SELECT count(*) FROM admin_base_applications() a
                    WHERE a.status = 'pending' AND a.answered_at IS NULL
                      AND a.expires_at >= v_now AND a.expires_at < v_now + interval '3 days'),
      'expiring_publishers', (SELECT count(DISTINCT a.publisher_id) FROM admin_base_applications() a
                               WHERE a.status = 'pending' AND a.answered_at IS NULL
                                 AND a.expires_at >= v_now AND a.expires_at < v_now + interval '3 days')
    ) INTO v_attention;
  EXCEPTION WHEN OTHERS THEN v_attention := NULL;
  END;

  -- 2. Answered within 14 days, over applications sent 14 to 44 days ago.
  BEGIN
    WITH apps AS MATERIALIZED (SELECT * FROM admin_base_applications()),
    waiting AS (
      SELECT a.publisher_id, count(*) AS n
      FROM apps a
      WHERE a.status = 'pending' AND a.answered_at IS NULL AND a.opportunity_open
      GROUP BY a.publisher_id
    ),
    -- Who to write to: never a blocked or frozen account. The total they are
    -- measured against is still everything that waits.
    ranked AS (
      SELECT w.n, row_number() OVER (ORDER BY w.n DESC, w.publisher_id) AS pos,
             sum(w.n) OVER (ORDER BY w.n DESC, w.publisher_id) AS running,
             (SELECT sum(w2.n) FROM waiting w2) AS total
      FROM waiting w
      JOIN profiles p ON p.id = w.publisher_id
      WHERE NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL
    ),
    -- Complete days only, ending yesterday, like the rest of the page: the
    -- day in progress would add people who applied minutes ago.
    recent AS (
      SELECT a.applicant_id, bool_or(a.answered_at IS NOT NULL) AS any_answer, min(a.applied_at) AS first_applied
      FROM apps a
      WHERE a.applied_at >= v_today - 30 AND a.applied_at < v_today
      GROUP BY a.applicant_id
    )
    SELECT jsonb_build_object(
      'goal', 60,
      'sent', (SELECT count(*) FROM apps a WHERE a.applied_at >= v_today - 44 AND a.applied_at < v_today - 14),
      'answered', (SELECT count(*) FROM apps a WHERE a.applied_at >= v_today - 44 AND a.applied_at < v_today - 14
                     AND a.answered_at IS NOT NULL AND a.answered_at <= a.applied_at + interval '14 days'),
      'applicants_30d', (SELECT count(*) FROM recent),
      'applicants_30d_unanswered', (SELECT count(*) FROM recent r WHERE NOT r.any_answer),
      -- Of those, the ones whose first application is from the last 3 days.
      'applicants_30d_unanswered_recent', (SELECT count(*) FROM recent r WHERE NOT r.any_answer AND r.first_applied >= v_today - 3),
      'waiting', coalesce((SELECT sum(w.n) FROM waiting w), 0),
      -- The smallest group of publishers, ten at most, that holds two thirds
      -- or more of what is waiting. Absent when there is no such group.
      'top_publishers', (SELECT jsonb_build_object('publishers', r.pos, 'waiting', r.running)
                           FROM ranked r
                          WHERE r.running * 3 >= r.total * 2 AND r.pos <= 10
                          ORDER BY r.pos LIMIT 1)
    ) INTO v_answers;
  EXCEPTION WHEN OTHERS THEN v_answers := NULL;
  END;

  -- 3. Signings.
  BEGIN
    SELECT jsonb_build_object(
      'goal', 10,
      'confirmed', (SELECT count(*) FROM admin_base_applications() a WHERE a.signed_at IS NOT NULL),
      'accepted_unconfirmed', (SELECT count(DISTINCT f.player_id)
                                 FROM opportunity_offers f
                                 JOIN admin_base_applications() a ON a.id = f.application_id
                                WHERE f.status = 'accepted' AND a.signed_at IS NULL)
    ) INTO v_signings;
  EXCEPTION WHEN OTHERS THEN v_signings := NULL;
  END;

  -- 4. Back after a month: opened Hockia on days 21 to 27 after joining, by
  --    the month of joining. The headline is the latest month with 30 or more
  --    members whose day 27 has passed. Months are never mixed.
  BEGIN
    WITH m AS (
      SELECT b.id, b.joined_at::date AS joined, date_trunc('month', b.joined_at)::date AS month
      FROM admin_base_members() b
    ),
    per AS (
      SELECT m.month,
             count(*) AS joined,
             count(*) FILTER (WHERE m.joined + 27 < v_today) AS measurable,
             count(*) FILTER (WHERE m.joined + 27 < v_today AND EXISTS (
               SELECT 1 FROM user_engagement_daily d
                WHERE d.user_id = m.id AND d.date BETWEEN m.joined + 21 AND m.joined + 27)) AS returned
      FROM m GROUP BY m.month
    ),
    head AS (SELECT * FROM per WHERE measurable >= 30 ORDER BY month DESC LIMIT 1)
    SELECT jsonb_build_object(
      'goal', 40,
      'month', (SELECT h.month FROM head h),
      'measurable', (SELECT h.measurable FROM head h),
      'returned', (SELECT h.returned FROM head h),
      'month_complete', (SELECT h.measurable = h.joined FROM head h),
      -- The newest month that cannot be measured yet, and when it can.
      'pending_month', (SELECT p.month FROM per p WHERE p.measurable < p.joined ORDER BY p.month DESC LIMIT 1),
      'pending_joined', (SELECT p.joined FROM per p WHERE p.measurable < p.joined ORDER BY p.month DESC LIMIT 1),
      'pending_from', (SELECT ((p.month + interval '1 month')::date + 27) FROM per p WHERE p.measurable < p.joined ORDER BY p.month DESC LIMIT 1),
      'members', (SELECT count(*) FROM m)
    ) INTO v_return;
  EXCEPTION WHEN OTHERS THEN v_return := NULL;
  END;

  -- 5. Growth: members who finished sign-up, in seven 7-day blocks that end
  --    yesterday. Block 1 is the latest.
  BEGIN
    WITH blocks AS (
      SELECT g AS pos, v_today - 7 * g AS starts, v_today - 7 * (g - 1) AS ends
      FROM generate_series(1, 7) g
    ),
    counted AS (
      SELECT b.pos, b.starts,
             (SELECT count(*) FROM admin_base_members() m WHERE m.joined_at::date >= b.starts AND m.joined_at::date < b.ends) AS n
      FROM blocks b
    ),
    latest AS (
      SELECT count(*) AS n,
             -- "direct" means nothing told us where they came from.
             count(*) FILTER (WHERE m.origin IN ('unknown', 'direct')) AS unknown_origin,
             count(*) FILTER (WHERE m.origin IN ('unknown', 'direct') AND m.signup_platform = 'ios') AS unknown_origin_ios
      FROM admin_base_members() m
      WHERE m.joined_at::date >= v_today - 7 AND m.joined_at::date < v_today
    )
    SELECT jsonb_build_object(
      'blocks', (SELECT jsonb_agg(jsonb_build_object('starts', c.starts, 'n', c.n) ORDER BY c.pos DESC) FROM counted c),
      'latest', (SELECT c.n FROM counted c WHERE c.pos = 1),
      'before', (SELECT round(avg(c.n)) FROM counted c WHERE c.pos BETWEEN 2 AND 5),
      'unknown_origin', (SELECT l.unknown_origin FROM latest l),
      'unknown_origin_ios', (SELECT l.unknown_origin_ios FROM latest l)
    ) INTO v_growth;
  EXCEPTION WHEN OTHERS THEN v_growth := NULL;
  END;

  -- 6. The plain numbers, each against the average of the 4 blocks before.
  BEGIN
    WITH blocks AS (
      SELECT g AS pos, v_today - 7 * g AS starts, v_today - 7 * (g - 1) AS ends
      FROM generate_series(1, 5) g
    ),
    opened AS (
      SELECT b.pos, (SELECT count(DISTINCT d.user_id) FROM user_engagement_daily d
                       JOIN admin_base_members() m ON m.id = d.user_id
                      WHERE d.date >= b.starts AND d.date < b.ends) AS n
      FROM blocks b
    ),
    applied AS (
      SELECT b.pos, (SELECT count(*) FROM admin_base_applications() a
                      WHERE a.applied_at >= b.starts AND a.applied_at < b.ends) AS n
      FROM blocks b
    ),
    opps AS (
      SELECT o.published_at, o.closed_at, o.status, o.taken_down_at
      FROM opportunities o JOIN profiles p ON p.id = o.club_id
      WHERE NOT coalesce(p.is_test_account, false) AND o.status IN ('open', 'closed') AND o.published_at IS NOT NULL
    ),
    open_at AS (
      -- Open at the end of each earlier block.
      SELECT b.pos, (SELECT count(*) FROM opps o
                      WHERE o.published_at < b.ends
                        AND (o.closed_at IS NULL OR o.closed_at >= b.ends)
                        AND (o.taken_down_at IS NULL OR o.taken_down_at >= b.ends)
                        AND (o.status = 'open' OR o.closed_at IS NOT NULL)) AS n
      FROM blocks b
    )
    SELECT jsonb_build_object(
      'members', (SELECT count(*) FROM admin_base_members()),
      'members_new_7d', (SELECT count(*) FROM admin_base_members() m WHERE m.joined_at::date >= v_today - 7 AND m.joined_at::date < v_today),
      'opened', (SELECT n FROM opened WHERE pos = 1),
      'opened_before', (SELECT round(avg(n)) FROM opened WHERE pos BETWEEN 2 AND 5),
      'open_opportunities', (SELECT count(*) FROM opps o WHERE o.status = 'open' AND o.taken_down_at IS NULL),
      'open_opportunities_before', (SELECT round(avg(n)) FROM open_at WHERE pos BETWEEN 2 AND 5),
      'applications', (SELECT n FROM applied WHERE pos = 1),
      'applications_before', (SELECT round(avg(n)) FROM applied WHERE pos BETWEEN 2 AND 5)
    ) INTO v_numbers;
  EXCEPTION WHEN OTHERS THEN v_numbers := NULL;
  END;

  RETURN jsonb_build_object(
    'read_at', v_now,
    'today', v_today,
    'attention', v_attention,
    'answers', v_answers,
    'signings', v_signings,
    'return', v_return,
    'growth', v_growth,
    'numbers', v_numbers
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_today() TO authenticated;

COMMENT ON FUNCTION public.admin_get_today() IS
  'New admin portal, Hoy page. Admin only. Built on admin_base_members and admin_base_applications so numbers match across pages.';
