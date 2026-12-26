-- New admin portal, slice B: "Usuarios" and its two detail pages, "Países"
-- and "Género y posición".
--
-- Everything is counted on admin_base_members and admin_base_applications, so
-- a number means the same on every page. Each block is calculated on its own;
-- one that fails is returned as null. No names, no emails, no birth dates.
-- Windows of 30 days are complete UTC days that end yesterday.

-- ── The members with what these pages group by. Internal. ───────────────────
CREATE OR REPLACE FUNCTION public.admin_base_people()
RETURNS TABLE (id uuid, role text, joined_at timestamptz, signed_up date, origin text, signup_platform text,
               country text, gender text, player_position text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- Country: where they live; if they did not say, their nationality. The
  -- four nations (GB-ENG, GB-SCT, GB-WLS, GB-NIR) count as GB. Two-letter code.
  SELECT m.id, m.role, m.joined_at, (timezone('utc', p.created_at))::date, m.origin, m.signup_platform,
         left(c.code, 2), nullif(p.gender::text, ''), nullif(p.position::text, '')
    FROM admin_base_members() m
    JOIN profiles p ON p.id = m.id
    LEFT JOIN countries c ON c.id = coalesce(p.base_country_id, p.nationality_country_id)
$$;
REVOKE ALL ON FUNCTION public.admin_base_people() FROM PUBLIC, anon, authenticated;

-- ── Usuarios ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_get_users()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
  v_groups jsonb; v_countries jsonb; v_signup jsonb; v_origins jsonb; v_roles jsonb; v_months jsonb;
  v_joined jsonb; v_unfinished jsonb; v_age jsonb; v_devices jsonb; v_players jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  -- One person, one group, checked in this order.
  BEGIN
    SELECT jsonb_build_object('registered', count(*),
             'members', count(*) FILTER (WHERE g = 'members'), 'unfinished', count(*) FILTER (WHERE g = 'unfinished'),
             'under18', count(*) FILTER (WHERE g = 'under18'), 'blocked', count(*) FILTER (WHERE g = 'blocked'))
      INTO v_groups
      FROM (SELECT CASE WHEN coalesce(p.is_blocked, false) THEN 'blocked'
                        WHEN p.frozen_minor_at IS NOT NULL OR p.date_of_birth > v_today - interval '18 years' THEN 'under18'
                        WHEN NOT coalesce(p.onboarding_completed, false) THEN 'unfinished'
                        ELSE 'members' END AS g
              FROM profiles p WHERE NOT coalesce(p.is_test_account, false)) x;
  EXCEPTION WHEN OTHERS THEN v_groups := NULL;
  END;

  -- The 7 countries with most players, and all of Hockia to compare with.
  BEGIN
    WITH per AS (
      SELECT country, count(*) FILTER (WHERE role = 'player') AS players, count(*) FILTER (WHERE role = 'club') AS clubs
        FROM admin_base_people() GROUP BY country
    )
    SELECT jsonb_build_object(
      'players', (SELECT coalesce(sum(players), 0) FROM per), 'clubs', (SELECT coalesce(sum(clubs), 0) FROM per),
      'rows', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.players DESC, t.clubs DESC, t.country), '[]')
                 FROM (SELECT * FROM per WHERE country IS NOT NULL AND players > 0 ORDER BY players DESC, clubs DESC, country LIMIT 7) t)
    ) INTO v_countries;
  EXCEPTION WHEN OTHERS THEN v_countries := NULL;
  END;

  -- Everyone who created an account, also those who left before choosing a
  -- role (they have no profile yet). Test accounts out.
  BEGIN
    SELECT jsonb_build_object(
      'now', jsonb_build_object('started', count(*) FILTER (WHERE recent), 'chose', count(*) FILTER (WHERE recent AND has_role), 'finished', count(*) FILTER (WHERE recent AND done)),
      'before', jsonb_build_object('started', count(*) FILTER (WHERE NOT recent), 'chose', count(*) FILTER (WHERE NOT recent AND has_role), 'finished', count(*) FILTER (WHERE NOT recent AND done)))
      INTO v_signup
      FROM (SELECT (timezone('utc', u.created_at))::date >= v_today - 30 AS recent, p.role IS NOT NULL AS has_role, coalesce(p.onboarding_completed, false) AS done
              FROM auth.users u LEFT JOIN profiles p ON p.id = u.id
             WHERE (timezone('utc', u.created_at))::date >= v_today - 60 AND (timezone('utc', u.created_at))::date < v_today
               AND NOT coalesce(p.is_test_account, false)) x;
  EXCEPTION WHEN OTHERS THEN v_signup := NULL;
  END;

  -- Where the members of the last 30 days came from. "direct" = nothing told us.
  BEGIN
    SELECT coalesce(jsonb_object_agg(k, n), '{}') INTO v_origins
      FROM (
        SELECT CASE WHEN origin IN ('unknown', 'direct') THEN CASE signup_platform WHEN 'ios' THEN 'unknown_ios' WHEN 'android' THEN 'unknown_android' ELSE 'unknown_web' END
                    WHEN origin = 'google_play' THEN 'google_play'
                    WHEN origin IN ('instagram', 'facebook', 'meta', 'linkedin', 'tiktok', 'youtube', 'twitter', 'x', 'whatsapp', 'threads', 'reddit') THEN 'social'
                    WHEN origin LIKE 'google%' OR origin IN ('bing', 'yahoo', 'duckduckgo', 'ecosia', 'referral:com.google.android.googlequicksearchbox') THEN 'search'
                    ELSE 'other' END AS k, count(*) AS n
          FROM admin_base_people()
         WHERE (timezone('utc', joined_at))::date >= v_today - 30 AND (timezone('utc', joined_at))::date < v_today
         GROUP BY 1) x;
  EXCEPTION WHEN OTHERS THEN v_origins := NULL;
  END;

  -- The same 30 days against the 30 before: how many, and of how many we know
  -- the origin. Sign-ups on iPhone stay out of the second part: Apple never
  -- says where a download came from, so nobody could improve that number.
  BEGIN
    SELECT jsonb_build_object('now', count(*) FILTER (WHERE recent), 'before', count(*) FILTER (WHERE NOT recent),
                              'told', count(*) FILTER (WHERE recent AND NOT iphone), 'known', count(*) FILTER (WHERE recent AND NOT iphone AND known),
                              'told_before', count(*) FILTER (WHERE NOT recent AND NOT iphone), 'known_before', count(*) FILTER (WHERE NOT recent AND NOT iphone AND known))
      INTO v_joined
      FROM (SELECT (timezone('utc', joined_at))::date >= v_today - 30 AS recent, origin NOT IN ('unknown', 'direct') AS known, signup_platform IS NOT DISTINCT FROM 'ios' AS iphone
              FROM admin_base_members()
             WHERE (timezone('utc', joined_at))::date >= v_today - 60 AND (timezone('utc', joined_at))::date < v_today) x;
  EXCEPTION WHEN OTHERS THEN v_joined := NULL;
  END;

  BEGIN
    SELECT coalesce(jsonb_object_agg(role, n), '{}') INTO v_roles FROM (SELECT role, count(*) AS n FROM admin_base_members() GROUP BY role) x;
  EXCEPTION WHEN OTHERS THEN v_roles := NULL;
  END;

  BEGIN
    WITH b AS MATERIALIZED (SELECT date_trunc('month', timezone('utc', joined_at))::date AS month FROM admin_base_members())
    SELECT jsonb_agg(jsonb_build_object('month', g.month::date, 'n', (SELECT count(*) FROM b WHERE b.month = g.month::date)) ORDER BY g.month) INTO v_months
      FROM generate_series(date_trunc('month', v_today) - interval '6 months', date_trunc('month', v_today), interval '1 month') g(month);
  EXCEPTION WHEN OTHERS THEN v_months := NULL;
  END;

  -- Sign-ups not finished, by the reminder emails that reached them.
  BEGIN
    SELECT jsonb_build_object('total', count(*), 'by_reminders',
             jsonb_build_array(count(*) FILTER (WHERE k = 0), count(*) FILTER (WHERE k = 1), count(*) FILTER (WHERE k = 2), count(*) FILTER (WHERE k >= 3)))
      INTO v_unfinished
      FROM (SELECT (SELECT count(*) FROM email_sends s WHERE s.recipient_id = p.id AND s.template_key = 'onboarding_reminder'
                      AND (s.delivered_at IS NOT NULL OR s.status IN ('delivered', 'opened', 'clicked'))) AS k
              FROM profiles p
             WHERE NOT coalesce(p.onboarding_completed, false) AND NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL
               AND NOT coalesce(p.is_test_account, false)
               AND (p.date_of_birth IS NULL OR p.date_of_birth <= v_today - interval '18 years')) x;
  EXCEPTION WHEN OTHERS THEN v_unfinished := NULL;
  END;

  -- Birth date given or not. Only the counts leave this function.
  BEGIN
    SELECT jsonb_build_object('people', count(*), 'confirmed', count(*) FILTER (WHERE p.date_of_birth IS NOT NULL),
             'missing', jsonb_build_object('player', count(*) FILTER (WHERE p.date_of_birth IS NULL AND m.role = 'player'),
                                           'coach', count(*) FILTER (WHERE p.date_of_birth IS NULL AND m.role = 'coach'),
                                           'umpire', count(*) FILTER (WHERE p.date_of_birth IS NULL AND m.role = 'umpire')),
             'hidden', count(*) FILTER (WHERE p.date_of_birth IS NULL
                         AND public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since)))
      INTO v_age
      FROM admin_base_members() m JOIN profiles p ON p.id = m.id
     WHERE m.role IN ('player', 'coach', 'umpire');
  EXCEPTION WHEN OTHERS THEN v_age := NULL;
  END;

  -- Members who opened Hockia in 30 days, by device. One person can use
  -- several. A row that says app or browser replaces the older row of the
  -- same platform that did not. Without one, the browser text decides: the
  -- phone app is a web view, and so are the browsers inside other apps,
  -- which name themselves.
  BEGIN
    WITH active AS MATERIALIZED (
      SELECT DISTINCT d.user_id AS id FROM user_engagement_daily d JOIN admin_base_members() m ON m.id = d.user_id
       WHERE d.date >= v_today - 30 AND d.date < v_today
    ),
    seen AS MATERIALIZED (
      SELECT ud.profile_id AS id, ud.platform, ud.last_seen_at,
             CASE WHEN ud.surface IS NOT NULL THEN ud.surface = 'app'
                  WHEN ud.is_pwa OR ud.user_agent ~* '(instagram|fban|fbav|fb_iab|linkedin|gsa/|tiktok|line/)' THEN false
                  WHEN ud.platform = 'ios' THEN ud.user_agent NOT LIKE '%Safari/%'
                  WHEN ud.platform = 'android' THEN ud.user_agent LIKE '%; wv)%'
             END AS in_app
        FROM user_devices ud JOIN active a ON a.id = ud.profile_id
       WHERE ud.last_seen_at >= v_today - 30
         AND NOT (ud.surface IS NULL AND EXISTS (SELECT 1 FROM user_devices o WHERE o.profile_id = ud.profile_id AND o.platform = ud.platform AND o.surface IS NOT NULL))
    ),
    phone AS (SELECT DISTINCT ON (id) id, in_app FROM seen WHERE platform IN ('ios', 'android') ORDER BY id, last_seen_at DESC)
    SELECT jsonb_build_object(
      'active', (SELECT count(*) FROM active),
      'ios', (SELECT count(DISTINCT id) FROM seen WHERE platform = 'ios'),
      'android', (SELECT count(DISTINCT id) FROM seen WHERE platform = 'android'),
      'desktop', (SELECT count(DISTINCT id) FROM seen WHERE platform = 'desktop'),
      'unknown', (SELECT count(*) FROM active a WHERE NOT EXISTS (SELECT 1 FROM seen s WHERE s.id = a.id)),
      'app', (SELECT count(*) FROM phone WHERE in_app),
      'browser', (SELECT count(*) FROM phone WHERE NOT in_app)
    ) INTO v_devices;
  EXCEPTION WHEN OTHERS THEN v_devices := NULL;
  END;

  BEGIN
    WITH pl AS MATERIALIZED (SELECT gender, player_position FROM admin_base_people() WHERE role = 'player'),
    open_roles AS (
      SELECT o.gender::text AS gender, coalesce(nullif(o.position::text, ''), 'none') AS pos FROM opportunities o JOIN profiles p ON p.id = o.club_id
       WHERE o.status = 'open' AND o.taken_down_at IS NULL AND o.opportunity_type = 'player' AND NOT coalesce(p.is_test_account, false)
    )
    SELECT jsonb_build_object(
      'men', (SELECT count(*) FROM pl WHERE gender = 'Men'), 'women', (SELECT count(*) FROM pl WHERE gender = 'Women'),
      'no_gender', (SELECT count(*) FROM pl WHERE gender IS NULL OR gender NOT IN ('Men', 'Women')),
      'positions', (SELECT coalesce(jsonb_object_agg(k, n), '{}') FROM (SELECT coalesce(player_position, 'none') AS k, count(*) AS n FROM pl GROUP BY 1) x),
      'open_positions', (SELECT coalesce(jsonb_object_agg(pos, n), '{}') FROM (SELECT pos, count(*) AS n FROM open_roles GROUP BY 1) x),
      'open_roles', (SELECT count(*) FROM open_roles),
      'open_men', (SELECT count(*) FROM open_roles WHERE gender = 'Men'), 'open_women', (SELECT count(*) FROM open_roles WHERE gender = 'Women')
    ) INTO v_players;
  EXCEPTION WHEN OTHERS THEN v_players := NULL;
  END;

  RETURN jsonb_build_object('today', v_today, 'groups', v_groups, 'countries', v_countries, 'signup', v_signup, 'origins', v_origins, 'joined', v_joined,
    'roles', v_roles, 'months', v_months, 'unfinished', v_unfinished, 'age', v_age, 'devices', v_devices, 'players', v_players);
END;
$$;

-- ── Usuarios > Países ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_get_users_countries()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  RETURN (
    WITH people AS MATERIALIZED (
      SELECT b.id, b.role, b.country,
             -- Back after a month: opened Hockia on days 30 to 36 after signing
             -- up. Only those whose 36 days are over, and since 6 January 2026,
             -- the first day with activity data.
             (b.signed_up >= date '2026-01-06' AND b.signed_up + 36 < v_today) AS measurable,
             EXISTS (SELECT 1 FROM user_engagement_daily d WHERE d.user_id = b.id AND d.date BETWEEN b.signed_up + 30 AND b.signed_up + 36) AS came_back,
             (b.role = 'club' AND EXISTS (SELECT 1 FROM opportunities o WHERE o.club_id = b.id AND o.status = 'open' AND o.taken_down_at IS NULL)) AS has_open
        FROM admin_base_people() b
    ),
    per AS (
      SELECT country, count(*) AS members, count(*) FILTER (WHERE role = 'player') AS players, count(*) FILTER (WHERE role = 'coach') AS coaches,
             count(*) FILTER (WHERE role = 'club') AS clubs, count(*) FILTER (WHERE has_open) AS clubs_open,
             count(*) FILTER (WHERE measurable) AS month_cases, count(*) FILTER (WHERE measurable AND came_back) AS month_hits
        FROM people GROUP BY country
    )
    SELECT jsonb_build_object(
      'no_country', coalesce((SELECT members FROM per WHERE country IS NULL), 0),
      'players', (SELECT coalesce(sum(players), 0) FROM per), 'clubs', (SELECT coalesce(sum(clubs), 0) FROM per), 'clubs_open', (SELECT coalesce(sum(clubs_open), 0) FROM per),
      'month_hits', (SELECT coalesce(sum(month_hits), 0) FROM per), 'month_cases', (SELECT coalesce(sum(month_cases), 0) FROM per),
      'rows', (SELECT coalesce(jsonb_agg(to_jsonb(per) ORDER BY members DESC, players DESC, country), '[]') FROM per WHERE country IS NOT NULL))
  );
END;
$$;

-- ── Usuarios > Género y posición ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_get_users_gender()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  RETURN (
    WITH people AS MATERIALIZED (SELECT * FROM admin_base_people() WHERE role IN ('player', 'coach')),
    pl AS MATERIALIZED (
      SELECT b.*, CASE b.gender WHEN 'Men' THEN 'men' WHEN 'Women' THEN 'women' END AS g,
             (b.signed_up >= date '2026-01-06' AND b.signed_up + 36 < v_today) AS measurable,
             EXISTS (SELECT 1 FROM user_engagement_daily d WHERE d.user_id = b.id AND d.date BETWEEN b.signed_up + 30 AND b.signed_up + 36) AS came_back,
             EXISTS (SELECT 1 FROM user_engagement_daily d WHERE d.user_id = b.id AND d.date >= v_today - 30 AND d.date < v_today) AS opened
        FROM people b WHERE b.role = 'player'
    ),
    apps AS MATERIALIZED (SELECT a.opportunity_id, a.applicant_id, a.applied_at FROM admin_base_applications() a),
    roles AS MATERIALIZED (
      SELECT o.id, CASE o.gender::text WHEN 'Men' THEN 'men' WHEN 'Women' THEN 'women' END AS g, o.position::text AS pos,
             (SELECT count(*) FROM apps WHERE apps.opportunity_id = o.id) AS applications
        FROM opportunities o JOIN profiles p ON p.id = o.club_id
       WHERE o.status = 'open' AND o.taken_down_at IS NULL AND o.opportunity_type = 'player' AND NOT coalesce(p.is_test_account, false)
    ),
    -- Who wrote first in the chats started 3 to 33 days ago. Never what was written.
    firsts AS (
      SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.sender_id, m.sent_at,
             CASE WHEN c.participant_one_id = m.sender_id THEN c.participant_two_id ELSE c.participant_one_id END AS other_id
        FROM messages m JOIN conversations c ON c.id = m.conversation_id
       ORDER BY m.conversation_id, m.sent_at, m.id
    ),
    written AS MATERIALIZED (
      SELECT DISTINCT f.other_id AS id FROM firsts f JOIN profiles s ON s.id = f.sender_id
       WHERE s.role IN ('club', 'coach') AND NOT coalesce(s.is_test_account, false) AND f.sent_at >= v_today - 33 AND f.sent_at < v_today - 3
    ),
    sides AS (
      SELECT v.g, (SELECT jsonb_build_object(
               'members', count(*),
               'joined', count(*) FILTER (WHERE (timezone('utc', joined_at))::date >= v_today - 30 AND (timezone('utc', joined_at))::date < v_today),
               'opened', count(*) FILTER (WHERE opened),
               'month_cases', count(*) FILTER (WHERE measurable), 'month_hits', count(*) FILTER (WHERE measurable AND came_back),
               'applied', count(*) FILTER (WHERE EXISTS (SELECT 1 FROM apps a WHERE a.applicant_id = pl.id AND a.applied_at >= v_today - 30 AND a.applied_at < v_today)),
               'written', count(*) FILTER (WHERE EXISTS (SELECT 1 FROM written w WHERE w.id = pl.id)))
               FROM pl WHERE v.g = 'all' OR pl.g = v.g)
             || (SELECT jsonb_build_object('roles', count(*), 'applications', coalesce(sum(applications), 0)) FROM roles WHERE v.g = 'all' OR roles.g = v.g) AS j
        FROM (VALUES ('men'), ('women'), ('all')) v(g)
    )
    SELECT jsonb_build_object(
      'today', v_today,
      'men', (SELECT j FROM sides WHERE g = 'men'), 'women', (SELECT j FROM sides WHERE g = 'women'), 'all', (SELECT j FROM sides WHERE g = 'all'),
      'no_gender', (SELECT count(*) FROM pl WHERE g IS NULL),
      'coaches', (SELECT count(*) FROM people WHERE role = 'coach'), 'coaches_no_gender', (SELECT count(*) FROM people WHERE role = 'coach' AND gender IS NULL),
      'roles', (SELECT count(*) FROM roles), 'applications', (SELECT coalesce(sum(applications), 0) FROM roles),
      'positions', (SELECT jsonb_agg(jsonb_build_object('position', v.pos,
          'men', jsonb_build_object('players', (SELECT count(*) FROM pl WHERE g = 'men' AND player_position = v.pos),
                                    'roles', (SELECT count(*) FROM roles WHERE g = 'men' AND pos = v.pos), 'applications', (SELECT coalesce(sum(applications), 0) FROM roles WHERE g = 'men' AND pos = v.pos)),
          'women', jsonb_build_object('players', (SELECT count(*) FROM pl WHERE g = 'women' AND player_position = v.pos),
                                    'roles', (SELECT count(*) FROM roles WHERE g = 'women' AND pos = v.pos), 'applications', (SELECT coalesce(sum(applications), 0) FROM roles WHERE g = 'women' AND pos = v.pos))) ORDER BY v.o)
          FROM (VALUES ('goalkeeper', 1), ('defender', 2), ('midfielder', 3), ('forward', 4)) v(pos, o)),
      'months', (SELECT jsonb_agg(jsonb_build_object('month', x.month::date,
          'all', (SELECT count(*) FROM pl WHERE date_trunc('month', timezone('utc', joined_at)) = x.month),
          'men', (SELECT count(*) FROM pl WHERE g = 'men' AND date_trunc('month', timezone('utc', joined_at)) = x.month),
          'women', (SELECT count(*) FROM pl WHERE g = 'women' AND date_trunc('month', timezone('utc', joined_at)) = x.month)) ORDER BY x.month)
          FROM generate_series(date_trunc('month', v_today::timestamp) - interval '4 months', date_trunc('month', v_today::timestamp), interval '1 month') x(month)))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_users() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_users_countries() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_users_gender() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_users_countries() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_users_gender() TO authenticated;

COMMENT ON FUNCTION public.admin_base_people() IS 'Internal base of the admin portal: members with country, gender and position. No API access.';
COMMENT ON FUNCTION public.admin_get_users() IS 'New admin portal, Usuarios. Admin only. Counts only.';
COMMENT ON FUNCTION public.admin_get_users_countries() IS 'New admin portal, Usuarios > Países. Admin only. Counts only.';
COMMENT ON FUNCTION public.admin_get_users_gender() IS 'New admin portal, Usuarios > Género y posición. Admin only. Counts only; never message text.';

-- ── "Ver quiénes son": the directory gets two lists ─────────────────────────
-- One more argument, with a default: a page that sends the eight it always
-- sent keeps working. Same body as 20260616120000 plus p_group.
DROP FUNCTION IF EXISTS public.admin_search_profiles(text, text, boolean, boolean, boolean, boolean, integer, integer);
CREATE OR REPLACE FUNCTION public.admin_search_profiles(
  p_query TEXT DEFAULT NULL,
  p_role TEXT DEFAULT NULL,
  p_is_blocked BOOLEAN DEFAULT NULL,
  p_is_test_account BOOLEAN DEFAULT NULL,
  p_onboarding_completed BOOLEAN DEFAULT NULL,
  p_zero_activity BOOLEAN DEFAULT NULL,
  p_limit INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0,
  p_group TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  email TEXT,
  full_name TEXT,
  username TEXT,
  role TEXT,
  nationality TEXT,
  nationality2 TEXT,
  base_location TEXT,
  is_blocked BOOLEAN,
  is_test_account BOOLEAN,
  is_verified BOOLEAN,
  onboarding_completed BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  avatar_url TEXT,
  total_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_count BIGINT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  SELECT COUNT(*)
  INTO v_total_count
  FROM profiles p
  WHERE
    (p_query IS NULL OR (
      p.email ILIKE '%' || p_query || '%' OR
      p.full_name ILIKE '%' || p_query || '%' OR
      p.username ILIKE '%' || p_query || '%' OR
      p.id::TEXT = p_query
    ))
    AND (p_role IS NULL OR p.role = p_role)
    AND (p_is_blocked IS NULL OR p.is_blocked = p_is_blocked)
    AND (p_is_test_account IS NULL OR p.is_test_account = p_is_test_account)
    AND (p_onboarding_completed IS NULL OR p.onboarding_completed = p_onboarding_completed)
    -- Zero-activity cohort (mirrors admin_get_zero_activity_users): non-test,
    -- signed up >= 7 days ago, and no value-action event logged.
    AND (NOT COALESCE(p_zero_activity, FALSE) OR (
      p.is_test_account = FALSE
      AND p.created_at <= now() - INTERVAL '7 days'
      AND NOT EXISTS (
        SELECT 1 FROM events e
        WHERE e.user_id = p.id
          AND e.event_name IN (
            'application_submit', 'message_send', 'friend_request_send',
            'post_create', 'reference_request_send', 'profile_update'
          )
      )
    ))
    -- The two lists Usuarios links to. Never anyone under 18, blocked or test.
    AND (p_group IS NULL OR (
      NOT COALESCE(p.is_test_account, FALSE) AND NOT COALESCE(p.is_blocked, FALSE) AND p.frozen_minor_at IS NULL
      AND (p.date_of_birth IS NULL OR p.date_of_birth <= (timezone('utc', now()))::date - INTERVAL '18 years')
      AND ((p_group = 'unfinished' AND NOT COALESCE(p.onboarding_completed, FALSE))
        OR (p_group = 'no_birth_date' AND p.onboarding_completed AND p.date_of_birth IS NULL AND p.role IN ('player', 'coach', 'umpire')))
    ));

  RETURN QUERY
  SELECT
    p.id,
    p.email,
    p.full_name,
    p.username,
    p.role,
    COALESCE(c.name, p.nationality) AS nationality,
    c2.name AS nationality2,
    p.base_location,
    p.is_blocked,
    p.is_test_account,
    p.is_verified,
    p.onboarding_completed,
    p.created_at,
    p.updated_at,
    p.avatar_url,
    v_total_count AS total_count
  FROM profiles p
  LEFT JOIN countries c ON c.id = p.nationality_country_id
  LEFT JOIN countries c2 ON c2.id = p.nationality2_country_id
  WHERE
    (p_query IS NULL OR (
      p.email ILIKE '%' || p_query || '%' OR
      p.full_name ILIKE '%' || p_query || '%' OR
      p.username ILIKE '%' || p_query || '%' OR
      p.id::TEXT = p_query
    ))
    AND (p_role IS NULL OR p.role = p_role)
    AND (p_is_blocked IS NULL OR p.is_blocked = p_is_blocked)
    AND (p_is_test_account IS NULL OR p.is_test_account = p_is_test_account)
    AND (p_onboarding_completed IS NULL OR p.onboarding_completed = p_onboarding_completed)
    AND (NOT COALESCE(p_zero_activity, FALSE) OR (
      p.is_test_account = FALSE
      AND p.created_at <= now() - INTERVAL '7 days'
      AND NOT EXISTS (
        SELECT 1 FROM events e
        WHERE e.user_id = p.id
          AND e.event_name IN (
            'application_submit', 'message_send', 'friend_request_send',
            'post_create', 'reference_request_send', 'profile_update'
          )
      )
    ))
    -- The two lists Usuarios links to. Never anyone under 18, blocked or test.
    AND (p_group IS NULL OR (
      NOT COALESCE(p.is_test_account, FALSE) AND NOT COALESCE(p.is_blocked, FALSE) AND p.frozen_minor_at IS NULL
      AND (p.date_of_birth IS NULL OR p.date_of_birth <= (timezone('utc', now()))::date - INTERVAL '18 years')
      AND ((p_group = 'unfinished' AND NOT COALESCE(p.onboarding_completed, FALSE))
        OR (p_group = 'no_birth_date' AND p.onboarding_completed AND p.date_of_birth IS NULL AND p.role IN ('player', 'coach', 'umpire')))
    ))
  ORDER BY (p_group = 'unfinished' AND p.role = 'club') DESC NULLS LAST, p.created_at DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_profiles(text, text, boolean, boolean, boolean, boolean, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_profiles(text, text, boolean, boolean, boolean, boolean, integer, integer, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
