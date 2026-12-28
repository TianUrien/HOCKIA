-- New admin portal, slice C: the "Resumen" of the Oportunidades page.
--
-- Built on admin_base_applications, so an application, an answer and "open"
-- mean the same here as on Hoy, Objetivos and Género y posición. What those
-- pages already say (people without an answer, confirmed signings, the group
-- that holds two thirds of what waits) is read from admin_get_today().
--
-- Each block is calculated on its own; one that fails is returned as null.
-- Names: only of clubs and coaches with people waiting (this page only, spec
-- "One source"). No applicant names, no contact details, no message text.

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
    viewers AS MATERIALIZED (
      SELECT DISTINCT e.user_id AS id, CASE WHEN e.created_at >= v_today - 30 THEN 'now' ELSE 'before' END AS w
        FROM events e JOIN admin_base_members() m ON m.id = e.user_id
       WHERE e.event_name = 'vacancy_view' AND e.created_at >= v_today - 60 AND e.created_at < v_today
         AND m.role IN ('player', 'coach')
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

COMMENT ON FUNCTION public.admin_get_opportunities_summary() IS
  'New admin portal, Oportunidades > Resumen. Admin only. Names only of clubs and coaches with people waiting; never applicants, contact details or message text.';
