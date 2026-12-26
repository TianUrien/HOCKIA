-- New admin portal, slice C: the three pages behind Uso.
--   Retención, Los que más entran, Quién le escribe a quién.
-- Admin only. Nothing of a member is changed. Numbers, and in two lists the member's name, role
-- and (for players) position. Never what anyone wrote.
-- Each block is calculated on its own; one that fails is returned as null.

-- ---------------------------------------------------------------------------
-- Hockia's own accounts: the brand, and whoever runs this portal. They count
-- in the totals and are left out of every list of names.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_base_own_accounts()
RETURNS TABLE (id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.profile_id FROM brands b WHERE b.slug = 'hockia' AND b.profile_id IS NOT NULL
  UNION
  SELECT u.id FROM auth.users u WHERE coalesce(u.raw_app_meta_data->>'is_admin', '') = 'true'
$$;
REVOKE ALL ON FUNCTION public.admin_base_own_accounts() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Retención: by role, by quarter of sign-up and by country.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_usage_retention()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
  c_activity_from constant date := '2026-01-06';       -- first day with activity data
  v_roles jsonb; v_quarters jsonb; v_countries jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  BEGIN
    WITH f AS MATERIALIZED (
      SELECT x.day_n, x.cohort_date, x.retained, b.role, b.country
        FROM admin_retention_facts(ARRAY[7, 15, 30, 45, 60, 90], 'any', 'bracket', c_activity_from, v_today - 1) x
        JOIN admin_base_people() b ON b.id = x.user_id
       WHERE x.eligible
    ),
    -- Joined in the last 183 days against the 183 before, as on Uso.
    r AS (
      SELECT CASE WHEN role IN ('player', 'coach', 'club') THEN role ELSE 'other' END AS role, day_n,
             count(*) FILTER (WHERE cohort_date >= v_today - 183) AS base,
             count(*) FILTER (WHERE cohort_date >= v_today - 183 AND retained) AS back,
             count(*) FILTER (WHERE cohort_date < v_today - 183 AND cohort_date >= v_today - 366) AS base_before,
             count(*) FILTER (WHERE cohort_date < v_today - 183 AND cohort_date >= v_today - 366 AND retained) AS back_before
        FROM f GROUP BY 1, 2
    ),
    q AS (
      SELECT date_trunc('quarter', cohort_date)::date AS starts, day_n, count(*) AS base, count(*) FILTER (WHERE retained) AS back
        FROM f WHERE cohort_date >= date_trunc('quarter', v_today) - interval '12 months' GROUP BY 1, 2
    ),
    c AS (SELECT country, count(*) AS base, count(*) FILTER (WHERE retained) AS back FROM f WHERE day_n = 30 GROUP BY 1)
    SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('role', role, 'day', day_n, 'base', base, 'back', back, 'base_before', base_before, 'back_before', back_before) ORDER BY role, day_n), '[]') FROM r),
           (SELECT coalesce(jsonb_agg(jsonb_build_object('starts', starts, 'day', day_n, 'base', base, 'back', back) ORDER BY starts, day_n), '[]') FROM q),
           (SELECT jsonb_build_object('base', coalesce(sum(base), 0), 'back', coalesce(sum(back), 0),
                     'rows', coalesce(jsonb_agg(jsonb_build_object('country', country, 'base', base, 'back', back) ORDER BY base DESC, country) FILTER (WHERE country IS NOT NULL AND base >= 10), '[]')) FROM c)
      INTO v_roles, v_quarters, v_countries;
  EXCEPTION WHEN OTHERS THEN v_roles := NULL; v_quarters := NULL; v_countries := NULL;
  END;

  RETURN jsonb_build_object('today', v_today, 'roles', v_roles, 'quarters', v_quarters, 'countries', v_countries);
END;
$$;

-- ---------------------------------------------------------------------------
-- Los que más entran: days with activity in the last 30 complete days.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_usage_active()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
  v_days jsonb; v_people jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  BEGIN
    WITH d AS (
      SELECT m.id, min(m.joined_at)::date AS joined, count(DISTINCT e.date) AS days
        FROM user_engagement_daily e JOIN admin_base_members() m ON m.id = e.user_id
       WHERE e.date >= v_today - 30 AND e.date < v_today GROUP BY m.id
    )
    SELECT jsonb_build_object('opened', count(*), 'joined_recently', count(*) FILTER (WHERE joined >= v_today - 30),
             'd1', count(*) FILTER (WHERE days = 1), 'd2', count(*) FILTER (WHERE days BETWEEN 2 AND 4), 'd5', count(*) FILTER (WHERE days BETWEEN 5 AND 9),
             'd10', count(*) FILTER (WHERE days BETWEEN 10 AND 19), 'd20', count(*) FILTER (WHERE days >= 20)) INTO v_days
      FROM d;
  EXCEPTION WHEN OTHERS THEN v_days := NULL;
  END;

  -- The first 10 of all, and the first 10 of each role with its own filter.
  BEGIN
    WITH d AS (
      SELECT m.id, m.role, count(DISTINCT e.date) AS days
        FROM user_engagement_daily e JOIN admin_base_members() m ON m.id = e.user_id
       WHERE e.date >= v_today - 30 AND e.date < v_today AND m.id NOT IN (SELECT o.id FROM admin_base_own_accounts() o)
       GROUP BY m.id, m.role
    ),
    ranked AS (
      SELECT d.*, row_number() OVER (ORDER BY days DESC, id) AS place, row_number() OVER (PARTITION BY role ORDER BY days DESC, id) AS in_role FROM d
    ),
    top AS MATERIALIZED (SELECT * FROM ranked WHERE place <= 10 OR (in_role <= 10 AND role IN ('player', 'coach', 'club')))
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Sin nombre'), 'role', t.role, 'days', t.days, 'place', t.place,
             'applied', (SELECT count(*) FROM opportunity_applications a WHERE a.applicant_id = t.id AND a.applied_at >= v_today - 30 AND a.applied_at < v_today),
             'wrote_to', (SELECT count(*) FROM conversations c
                           WHERE (c.participant_one_id = t.id OR c.participant_two_id = t.id) AND c.created_at >= v_today - 30 AND c.created_at < v_today
                             AND (SELECT ms.sender_id FROM messages ms WHERE ms.conversation_id = c.id ORDER BY ms.sent_at, ms.id LIMIT 1) = t.id)) ORDER BY t.place), '[]') INTO v_people
      FROM top t JOIN profiles p ON p.id = t.id;
  EXCEPTION WHEN OTHERS THEN v_people := NULL;
  END;

  RETURN jsonb_build_object('today', v_today, 'days', v_days, 'people', v_people);
END;
$$;

-- ---------------------------------------------------------------------------
-- Quién le escribe a quién: the same chats as the Mensajes card of Uso. Started
-- 3 to 33 days ago; answered = the other person wrote within 3 days.
-- Two people share one conversation, so a chat is also a person.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_usage_messages()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
  v_pairs jsonb; v_wanted jsonb; v_players jsonb; v_senders jsonb; v_silent_people int;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  BEGIN
    WITH chats AS (
      SELECT c.id, c.created_at, c.participant_one_id AS a, c.participant_two_id AS b,
             (SELECT ms.sender_id FROM messages ms WHERE ms.conversation_id = c.id ORDER BY ms.sent_at, ms.id LIMIT 1) AS sender
        FROM conversations c JOIN profiles x ON x.id = c.participant_one_id JOIN profiles y ON y.id = c.participant_two_id
       WHERE c.created_at >= v_today - 33 AND c.created_at < v_today - 3
         AND NOT coalesce(x.is_test_account, false) AND NOT coalesce(y.is_test_account, false)
    ),
    k AS MATERIALIZED (
      SELECT c.sender, CASE WHEN c.sender = c.a THEN c.b ELSE c.a END AS receiver,
             EXISTS (SELECT 1 FROM messages r WHERE r.conversation_id = c.id AND r.sender_id <> c.sender AND r.sent_at <= c.created_at + interval '3 days') AS answered
        FROM chats c WHERE c.sender IS NOT NULL
    ),
    -- Lists of names: members only, and none of Hockia's own accounts.
    who AS MATERIALIZED (
      SELECT b.id, b.role, b.gender, b.player_position, coalesce(nullif(btrim(p.full_name), ''), 'Sin nombre') AS name
        FROM admin_base_people() b JOIN profiles p ON p.id = b.id
    ),
    own AS MATERIALIZED (SELECT o.id FROM admin_base_own_accounts() o),
    pairs AS (
      SELECT s.role::text AS s, r.role::text AS r, count(*) AS chats, count(*) FILTER (WHERE k.answered) AS answered
        FROM k JOIN profiles s ON s.id = k.sender JOIN profiles r ON r.id = k.receiver GROUP BY 1, 2
    ),
    wanted AS (
      SELECT w.id, w.name, w.role, count(*) AS wrote, count(*) FILTER (WHERE k.answered) AS answered
        FROM k JOIN who w ON w.id = k.receiver WHERE w.role IN ('club', 'coach') AND w.id NOT IN (SELECT id FROM own)
       GROUP BY w.id, w.name, w.role HAVING count(*) >= 5
    ),
    written AS MATERIALIZED (
      SELECT w.id, w.name, w.gender, w.player_position AS position, count(*) AS wrote
        FROM k JOIN who w ON w.id = k.receiver JOIN profiles s ON s.id = k.sender
       WHERE w.role = 'player' AND s.role IN ('club', 'coach') GROUP BY w.id, w.name, w.gender, w.player_position
    ),
    senders AS (
      SELECT w.id, w.name, w.role, count(*) AS wrote, count(*) FILTER (WHERE k.answered) AS answered
        FROM k JOIN who w ON w.id = k.sender WHERE w.id NOT IN (SELECT id FROM own) GROUP BY w.id, w.name, w.role HAVING count(*) >= 5
    )
    SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('from', s, 'to', r, 'chats', chats, 'answered', answered) ORDER BY chats DESC, s, r), '[]') FROM pairs),
           (SELECT coalesce(jsonb_agg(to_jsonb(wanted) ORDER BY wrote DESC, answered, name), '[]') FROM wanted),
           jsonb_build_object(
             'women', (SELECT count(*) FROM who WHERE role = 'player' AND gender = 'Women'), 'men', (SELECT count(*) FROM who WHERE role = 'player' AND gender = 'Men'),
             'women_written', (SELECT count(*) FROM written WHERE gender = 'Women'), 'men_written', (SELECT count(*) FROM written WHERE gender = 'Men'),
             'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'position', t.position, 'wrote', t.wrote) ORDER BY t.wrote DESC, t.name), '[]')
                        FROM (SELECT * FROM written WHERE wrote >= 2 AND id NOT IN (SELECT id FROM own) ORDER BY wrote DESC, name LIMIT 5) t)),
           (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.wrote DESC, t.name), '[]') FROM (SELECT * FROM senders ORDER BY wrote DESC, name LIMIT 10) t),
           -- People, not chats: one person may have written to several of them.
           (SELECT count(DISTINCT k.sender) FROM k JOIN wanted ON wanted.id = k.receiver WHERE wanted.answered = 0)
      INTO v_pairs, v_wanted, v_players, v_senders, v_silent_people;
  EXCEPTION WHEN OTHERS THEN v_pairs := NULL; v_wanted := NULL; v_players := NULL; v_senders := NULL; v_silent_people := NULL;
  END;

  -- Legal, 2026-12-24 (answer 11): every opening of these lists is written
  -- down. Who and when; no names of members.
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'open_usage_messages', 'usage', auth.uid(), '{}'::jsonb);

  RETURN jsonb_build_object('today', v_today, 'pairs', v_pairs, 'wanted', v_wanted, 'silent_people', v_silent_people, 'players', v_players, 'senders', v_senders);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_usage_retention() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_usage_active() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_usage_messages() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_usage_retention() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_usage_active() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_usage_messages() TO authenticated;

COMMENT ON FUNCTION public.admin_base_own_accounts() IS 'Internal: Hockia''s brand and the accounts that run the admin portal. Left out of lists of names.';
COMMENT ON FUNCTION public.admin_get_usage_retention() IS 'New admin portal, Uso > Retención. Admin only, counts only.';
COMMENT ON FUNCTION public.admin_get_usage_active() IS 'New admin portal, Uso > Los que más entran. Admin only. Names of the most active members; no content.';
COMMENT ON FUNCTION public.admin_get_usage_messages() IS 'New admin portal, Uso > Quién le escribe a quién. Admin only. Who wrote to whom, as counts and names; never message text. Every opening is written to admin_audit_logs.';
