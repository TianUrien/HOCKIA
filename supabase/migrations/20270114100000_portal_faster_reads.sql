-- Oportunidades and Uso of the admin portal, faster. Same numbers.
--
-- 1. admin_get_opportunities_summary(): who opened an opportunity is read once
--    and then matched with the members, not once per member.
-- 2. admin_retention_facts() (Uso, its Retención page, the monthly report): who
--    came back is worked out in one pass, not person by person.
-- Nothing else in them changed. Compare: supabase/tests/security/portal_faster_reads.probe.sql
-- Rollback: supabase/rollbacks/20270114100000_portal_faster_reads.down.sql

CREATE OR REPLACE FUNCTION public.admin_get_opportunities_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
  v_open jsonb; v_path jsonb; v_path_before jsonb; v_waiting jsonb; v_supply jsonb; v_push jsonb; v_answers_before jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  -- Open today, and by how many clubs and coaches.
  BEGIN
    SELECT jsonb_build_object('roles', count(*), 'publishers', count(DISTINCT o.club_id)) INTO v_open
      FROM opportunities o JOIN profiles p ON p.id = o.club_id
     WHERE o.status = 'open' AND o.taken_down_at IS NULL AND NOT coalesce(p.is_test_account, false);
  EXCEPTION WHEN OTHERS THEN v_open := NULL;
  END;

  -- People, not applications: the last 30 complete days, and the 30 before.
  -- Players and coaches among the members (admin_base_members), as on Uso. Who
  -- applied is counted as on Hoy, and is always part of the steps before. From "applied" on it follows the people who applied
  -- in those days, whatever day the rest came: the month before has had longer
  -- to be answered, so only "viewed" and "applied" can be compared fairly.
  BEGIN
    WITH apps AS MATERIALIZED (
      SELECT a.id, a.applicant_id, a.status, a.answered_at, CASE WHEN a.applied_at >= v_today - 30 THEN 'now' ELSE 'before' END AS w
        FROM admin_base_applications() a
       WHERE a.applied_at >= v_today - 60 AND a.applied_at < v_today
    ),
    -- Read once, before the members: joined directly, the views of everyone were
    -- read again for each member.
    views AS MATERIALIZED (
      SELECT DISTINCT e.user_id AS id, CASE WHEN e.created_at >= v_today - 30 THEN 'now' ELSE 'before' END AS w
        FROM events e
       WHERE e.event_name = 'vacancy_view' AND e.created_at >= v_today - 60 AND e.created_at < v_today
         AND e.user_id IS NOT NULL
    ),
    viewers AS MATERIALIZED (
      SELECT v.id, v.w FROM views v JOIN admin_base_members() m ON m.id = v.id WHERE m.role IN ('player', 'coach')
      -- Nobody applies without opening it: a view that was not recorded still counts.
      UNION SELECT applicant_id, w FROM apps
    ),
    opened AS (
      SELECT d.user_id AS id, CASE WHEN d.date >= v_today - 30 THEN 'now' ELSE 'before' END AS w
        FROM user_engagement_daily d JOIN admin_base_members() m ON m.id = d.user_id
       WHERE d.date >= v_today - 60 AND d.date < v_today AND m.role IN ('player', 'coach')
      -- Each step is part of the one before.
      UNION SELECT id, w FROM viewers
    ),
    per AS (
      SELECT v.w, jsonb_build_object(
        'opened', (SELECT count(*) FROM opened o WHERE o.w = v.w),
        'viewed', (SELECT count(*) FROM viewers x WHERE x.w = v.w),
        'applied', (SELECT count(DISTINCT applicant_id) FROM apps WHERE apps.w = v.w),
        'answered', (SELECT count(DISTINCT applicant_id) FROM apps WHERE apps.w = v.w AND answered_at IS NOT NULL),
        'shortlisted', (SELECT count(DISTINCT applicant_id) FROM apps
                         WHERE apps.w = v.w AND (status IN ('shortlisted', 'offered', 'accepted', 'offer_declined', 'signed_pending_confirmation', 'signed')
                            OR EXISTS (SELECT 1 FROM application_status_history h WHERE h.application_id = apps.id AND h.new_status = 'shortlisted'))),
        'accepted', (SELECT count(DISTINCT apps.applicant_id) FROM apps JOIN opportunity_offers f ON f.application_id = apps.id WHERE apps.w = v.w AND f.status = 'accepted')
      ) AS j FROM (VALUES ('now'), ('before')) v(w)
    )
    SELECT (SELECT j FROM per WHERE w = 'now'), (SELECT j FROM per WHERE w = 'before') INTO v_path, v_path_before;
  EXCEPTION WHEN OTHERS THEN v_path := NULL; v_path_before := NULL;
  END;

  -- Who has people waiting: the same applications Hoy counts as waiting. A
  -- blocked or frozen account is never on a list of who to write to.
  BEGIN
    WITH per AS (
      SELECT a.publisher_id AS id, count(*) AS waiting, min(a.applied_at) AS oldest, min(a.expires_at) AS expires
        FROM admin_base_applications() a
       WHERE a.status = 'pending' AND a.answered_at IS NULL AND a.opportunity_open
       GROUP BY a.publisher_id
    )
    SELECT jsonb_build_object(
      'total', coalesce((SELECT sum(waiting) FROM per), 0),
      'rows', coalesce(jsonb_agg(jsonb_build_object(
        'id', per.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Sin nombre'), 'waiting', per.waiting,
        'oldest_at', per.oldest, 'expires_at', per.expires,
        'last_visit', (SELECT max(d.date) FROM user_engagement_daily d WHERE d.user_id = per.id),
        'push', coalesce(p.notify_push, true) AND EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.profile_id = per.id)
      ) ORDER BY per.waiting DESC, per.id), '[]')
    ) INTO v_waiting
      FROM per JOIN profiles p ON p.id = per.id
     WHERE NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL;
  EXCEPTION WHEN OTHERS THEN v_waiting := NULL;
  END;

  -- Applications per open opportunity for players, as in Género y posición.
  BEGIN
    WITH apps AS MATERIALIZED (SELECT a.opportunity_id FROM admin_base_applications() a),
    roles AS MATERIALIZED (
      SELECT CASE WHEN o.position::text = 'goalkeeper' THEN 'goalkeepers'
                  WHEN o.gender::text = 'Men' THEN 'men' WHEN o.gender::text = 'Women' THEN 'women' ELSE 'mixed' END AS g,
             (SELECT count(*) FROM apps WHERE apps.opportunity_id = o.id) AS applications
        FROM opportunities o JOIN profiles p ON p.id = o.club_id
       WHERE o.status = 'open' AND o.taken_down_at IS NULL AND o.opportunity_type = 'player' AND NOT coalesce(p.is_test_account, false)
    )
    SELECT jsonb_build_object(
      'roles', (SELECT count(*) FROM roles), 'applications', (SELECT coalesce(sum(applications), 0) FROM roles),
      'groups', (SELECT jsonb_agg(jsonb_build_object('group', v.g,
                   'roles', (SELECT count(*) FROM roles WHERE roles.g = v.g),
                   'applications', (SELECT coalesce(sum(applications), 0) FROM roles WHERE roles.g = v.g)) ORDER BY v.o)
                   FROM (VALUES ('men', 1), ('women', 2), ('mixed', 3), ('goalkeepers', 4)) v(g, o))
    ) INTO v_supply;
  EXCEPTION WHEN OTHERS THEN v_supply := NULL;
  END;

  -- Answered in 14 days, by whether the publisher has notifications on today.
  -- The applications are the ones of Hoy's headline (sent 14 to 44 days ago).
  BEGIN
    WITH apps AS (
      SELECT a.publisher_id, coalesce(a.answered_at <= a.applied_at + interval '14 days', false) AS answered,
             coalesce(p.notify_push, true) AND EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.profile_id = a.publisher_id) AS push
        FROM admin_base_applications() a JOIN profiles p ON p.id = a.publisher_id
       WHERE a.applied_at >= v_today - 44 AND a.applied_at < v_today - 14
    )
    SELECT jsonb_build_object(
      'goal', 60,
      'on', (SELECT jsonb_build_object('publishers', count(DISTINCT publisher_id), 'sent', count(*), 'answered', count(*) FILTER (WHERE answered)) FROM apps WHERE push),
      'off', (SELECT jsonb_build_object('publishers', count(DISTINCT publisher_id), 'sent', count(*), 'answered', count(*) FILTER (WHERE answered)) FROM apps WHERE NOT push)
    ) INTO v_push;
  EXCEPTION WHEN OTHERS THEN v_push := NULL;
  END;

  -- Hoy's headline (admin_get_today: sent 14 to 44 days ago), 30 days earlier.
  BEGIN
    SELECT jsonb_build_object('sent', count(*), 'answered', count(*) FILTER (WHERE a.answered_at <= a.applied_at + interval '14 days')) INTO v_answers_before
      FROM admin_base_applications() a WHERE a.applied_at >= v_today - 74 AND a.applied_at < v_today - 44;
  EXCEPTION WHEN OTHERS THEN v_answers_before := NULL;
  END;

  RETURN jsonb_build_object('read_at', now(), 'today', v_today, 'open', v_open, 'path', v_path, 'path_before', v_path_before, 'answers_before', v_answers_before, 'waiting', v_waiting, 'supply', v_supply, 'push', v_push);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_opportunities_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_opportunities_summary() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_retention_facts(
  p_days        integer[] DEFAULT ARRAY[7, 15, 30],
  p_activity    text      DEFAULT 'any',
  p_method      text      DEFAULT 'bracket',
  p_cohort_from date      DEFAULT NULL,
  p_cohort_to   date      DEFAULT NULL,
  p_role        text      DEFAULT NULL,
  p_country_id  integer   DEFAULT NULL,
  p_platform    text      DEFAULT NULL,
  p_source      text      DEFAULT NULL
)
RETURNS TABLE (
  user_id     uuid,
  cohort_date date,
  role        text,
  day_n       integer,
  eligible    boolean,
  retained    boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
-- The OUT parameters share names with columns below (cohort_date, day_n,
-- eligible, retained); resolve any bare reference to the column.
#variable_conflict use_column
DECLARE
  v_today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  IF p_method NOT IN ('bracket', 'on', 'on_or_after') THEN
    RAISE EXCEPTION 'Unknown retention method: %', p_method;
  END IF;
  IF p_activity NOT IN ('any', 'meaningful') THEN
    RAISE EXCEPTION 'Unknown activity mode: %', p_activity;
  END IF;
  IF p_days IS NULL OR array_length(p_days, 1) IS NULL OR array_length(p_days, 1) > 8 THEN
    RAISE EXCEPTION 'p_days must hold between 1 and 8 checkpoints';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_days) d WHERE d < 1 OR d > 365) THEN
    RAISE EXCEPTION 'Retention checkpoints must be between day 1 and day 365';
  END IF;

  RETURN QUERY
  WITH cohort AS MATERIALIZED (
    SELECT
      p.id,
      (p.created_at AT TIME ZONE 'UTC')::date AS cohort_date,
      p.role AS member_role
    FROM profiles p
    LEFT JOIN signup_attribution sa ON sa.user_id = p.id
    WHERE COALESCE(p.is_test_account, false) = false
      AND COALESCE(p.is_blocked, false) = false
      AND p.frozen_minor_at IS NULL
      AND (p_cohort_from IS NULL OR (p.created_at AT TIME ZONE 'UTC')::date >= p_cohort_from)
      AND (p_cohort_to   IS NULL OR (p.created_at AT TIME ZONE 'UTC')::date <= p_cohort_to)
      AND (p_role        IS NULL OR p.role = p_role)
      AND (p_country_id  IS NULL OR p.base_country_id = p_country_id)
      AND (p_platform    IS NULL OR p.last_platform = p_platform)
      AND (p_source      IS NULL OR COALESCE(NULLIF(sa.first_source, ''), 'direct') = p_source)
  ),
  -- One row per member per day they were active. Bounded to the cohort's own
  -- history so the scan never widens with the size of the tables.
  acts AS MATERIALIZED (
    SELECT DISTINCT a.user_id AS uid, a.activity_date
    FROM (
      -- 'any' — a real authenticated session, from the daily rollup.
      SELECT ued.user_id, ued.date AS activity_date
      FROM user_engagement_daily ued
      JOIN cohort c ON c.id = ued.user_id
      WHERE p_activity = 'any' AND ued.date >= c.cohort_date

      UNION ALL
      -- 'meaningful' — core actions, straight from the domain tables.
      SELECT oa.applicant_id, (oa.applied_at AT TIME ZONE 'UTC')::date
      FROM opportunity_applications oa JOIN cohort c ON c.id = oa.applicant_id
      WHERE p_activity = 'meaningful' AND (oa.applied_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT m.sender_id, (m.sent_at AT TIME ZONE 'UTC')::date
      FROM messages m JOIN cohort c ON c.id = m.sender_id
      WHERE p_activity = 'meaningful' AND m.deleted_at IS NULL
        AND (m.sent_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT f.requester_id, (f.created_at AT TIME ZONE 'UTC')::date
      FROM profile_friendships f JOIN cohort c ON c.id = f.requester_id
      WHERE p_activity = 'meaningful' AND (f.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT f.user_one, (f.accepted_at AT TIME ZONE 'UTC')::date
      FROM profile_friendships f JOIN cohort c ON c.id = f.user_one
      WHERE p_activity = 'meaningful' AND f.accepted_at IS NOT NULL
        AND (f.accepted_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT f.user_two, (f.accepted_at AT TIME ZONE 'UTC')::date
      FROM profile_friendships f JOIN cohort c ON c.id = f.user_two
      WHERE p_activity = 'meaningful' AND f.accepted_at IS NOT NULL
        AND (f.accepted_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT sp.owner_id, (sp.created_at AT TIME ZONE 'UTC')::date
      FROM saved_profiles sp JOIN cohort c ON c.id = sp.owner_id
      WHERE p_activity = 'meaningful' AND (sp.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT sl.owner_id, (sl.created_at AT TIME ZONE 'UTC')::date
      FROM shortlists sl JOIN cohort c ON c.id = sl.owner_id
      WHERE p_activity = 'meaningful' AND (sl.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT up.author_id, (up.created_at AT TIME ZONE 'UTC')::date
      FROM user_posts up JOIN cohort c ON c.id = up.author_id
      WHERE p_activity = 'meaningful' AND up.deleted_at IS NULL
        AND (up.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT pc.author_id, (pc.created_at AT TIME ZONE 'UTC')::date
      FROM post_comments pc JOIN cohort c ON c.id = pc.author_id
      WHERE p_activity = 'meaningful' AND pc.deleted_at IS NULL
        AND (pc.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT pr.requester_id, (pr.created_at AT TIME ZONE 'UTC')::date
      FROM profile_references pr JOIN cohort c ON c.id = pr.requester_id
      WHERE p_activity = 'meaningful' AND (pr.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT pr.reference_id, (pr.responded_at AT TIME ZONE 'UTC')::date
      FROM profile_references pr JOIN cohort c ON c.id = pr.reference_id
      WHERE p_activity = 'meaningful' AND pr.responded_at IS NOT NULL
        AND (pr.responded_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT de.user_id, (de.created_at AT TIME ZONE 'UTC')::date
      FROM discovery_events de JOIN cohort c ON c.id = de.user_id
      WHERE p_activity = 'meaningful' AND (de.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT av.viewer_id, (av.first_viewed_at AT TIME ZONE 'UTC')::date
      FROM application_views av JOIN cohort c ON c.id = av.viewer_id
      WHERE p_activity = 'meaningful' AND (av.first_viewed_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT o.club_id, (o.created_at AT TIME ZONE 'UTC')::date
      FROM opportunities o JOIN cohort c ON c.id = o.club_id
      WHERE p_activity = 'meaningful' AND (o.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
      UNION ALL
      SELECT COALESCE(e.user_id, e.resolved_user_id), (e.created_at AT TIME ZONE 'UTC')::date
      FROM events e JOIN cohort c ON c.id = COALESCE(e.user_id, e.resolved_user_id)
      WHERE p_activity = 'meaningful'
        AND e.event_name IN (
          'vacancy_view', 'opportunity_create', 'application_submit',
          'conversation_start', 'friend_request_send', 'profile_edit',
          'search', 'search_result_click'
        )
        AND (e.created_at AT TIME ZONE 'UTC')::date >= c.cohort_date
    ) a(user_id, activity_date)
    WHERE a.user_id IS NOT NULL
  ),
  back AS MATERIALIZED (
    -- Who came back at each checkpoint, in one pass. Asking it person by person
    -- read every active day of everyone each time.
    SELECT DISTINCT a.uid, d.day_n
      FROM acts a
      JOIN cohort c ON c.id = a.uid
      CROSS JOIN unnest(p_days) AS d(day_n)
     WHERE public.retention_day_matches(a.activity_date, c.cohort_date, d.day_n, p_method)
  )
  SELECT
    c.id,
    c.cohort_date,
    c.member_role,
    d.day_n,
    public.retention_is_eligible(c.cohort_date, d.day_n, p_method, v_today) AS eligible,
    -- Retained implies eligible, so a member is counted at most once per
    -- checkpoint and the numerator can never exceed the denominator.
    public.retention_is_eligible(c.cohort_date, d.day_n, p_method, v_today) AND b.uid IS NOT NULL AS retained
  FROM cohort c
  CROSS JOIN unnest(p_days) AS d(day_n)
  LEFT JOIN back b ON b.uid = c.id AND b.day_n = d.day_n;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_retention_facts(integer[], text, text, date, date, text, integer, text, text) FROM PUBLIC, anon, authenticated;
