-- New admin portal, slice C: the numbers of the Uso page.
--
-- One base per block, and every count comes with the same count for the 30
-- days before. null means "there is no history", never 0.
-- Counts only: no names, no message text, nothing a member wrote.
-- Each block is calculated on its own; one that fails is returned as null.

CREATE OR REPLACE FUNCTION public.admin_get_usage_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;      -- windows end yesterday
  -- First day each of these was recorded. Before it there is nothing to compare with.
  c_ai_from constant date := '2026-11-21';
  c_deletions_from constant date := '2026-12-12';
  c_activity_from constant date := '2026-01-06';
  v_return jsonb; v_weeks jsonb; v_chats jsonb; v_doing jsonb; v_doing_before jsonb; v_push jsonb; v_ai jsonb; v_deleted jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  -- Opened Hockia on days N to N+6 after joining, only people whose week is
  -- over: joined in the last 183 days against the 183 before.
  BEGIN
    SELECT jsonb_agg(jsonb_build_object('day', x.day_n, 'base', x.base, 'back', x.back, 'base_before', x.base_before, 'back_before', x.back_before) ORDER BY x.day_n) INTO v_return
      FROM (
        SELECT f.day_n,
               count(*) FILTER (WHERE f.eligible AND f.cohort_date >= v_today - 183) AS base,
               count(*) FILTER (WHERE f.eligible AND f.retained AND f.cohort_date >= v_today - 183) AS back,
               count(*) FILTER (WHERE f.eligible AND f.cohort_date < v_today - 183) AS base_before,
               count(*) FILTER (WHERE f.eligible AND f.retained AND f.cohort_date < v_today - 183) AS back_before
          FROM admin_retention_facts(ARRAY[7, 15, 30, 45, 60, 90], 'any', 'bracket', GREATEST(v_today - 366, c_activity_from), v_today - 1) f
          JOIN admin_base_members() m ON m.id = f.user_id
         GROUP BY f.day_n
      ) x;
  EXCEPTION WHEN OTHERS THEN v_return := NULL;
  END;

  -- Seven 7-day blocks that end yesterday. Only members who had already
  -- joined when the block began, so new sign-ups do not lift it.
  BEGIN
    WITH m AS MATERIALIZED (SELECT id, joined_at::date AS joined FROM admin_base_members()),
    blocks AS (SELECT g AS pos, v_today - 7 * g AS starts, v_today - 7 * (g - 1) AS ends FROM generate_series(1, 7) g)
    SELECT jsonb_agg(jsonb_build_object('starts', b.starts,
             'members', (SELECT count(*) FROM m WHERE m.joined < b.starts),
             'opened', (SELECT count(DISTINCT d.user_id) FROM user_engagement_daily d JOIN m ON m.id = d.user_id
                         WHERE d.date >= b.starts AND d.date < b.ends AND m.joined < b.starts)) ORDER BY b.pos DESC) INTO v_weeks
      FROM blocks b;
  EXCEPTION WHEN OTHERS THEN v_weeks := NULL;
  END;

  -- New chats, 3 to 33 days ago: did the other person write within 3 days?
  BEGIN
    WITH chats AS MATERIALIZED (
      SELECT c.id, c.created_at, (SELECT ms.sender_id FROM messages ms WHERE ms.conversation_id = c.id ORDER BY ms.sent_at, ms.id LIMIT 1) AS starter
        FROM conversations c JOIN profiles a ON a.id = c.participant_one_id JOIN profiles b ON b.id = c.participant_two_id
       WHERE c.created_at >= v_today - 63 AND c.created_at < v_today - 3
         AND NOT coalesce(a.is_test_account, false) AND NOT coalesce(b.is_test_account, false)
    ),
    judged AS (
      SELECT c.created_at >= v_today - 33 AS recent,
             EXISTS (SELECT 1 FROM messages r WHERE r.conversation_id = c.id AND r.sender_id <> c.starter AND r.sent_at <= c.created_at + interval '3 days') AS answered
        FROM chats c WHERE c.starter IS NOT NULL
    )
    SELECT jsonb_build_object('started', count(*) FILTER (WHERE recent), 'answered', count(*) FILTER (WHERE recent AND answered),
                              'started_before', count(*) FILTER (WHERE NOT recent), 'answered_before', count(*) FILTER (WHERE NOT recent AND answered)) INTO v_chats
      FROM judged;
  EXCEPTION WHEN OTHERS THEN v_chats := NULL;
  END;

  -- What they do. One base: members who opened Hockia in the window. A row
  -- counts only people inside that base.
  BEGIN
    WITH opened AS MATERIALIZED (
      SELECT DISTINCT d.user_id AS id, CASE WHEN d.date >= v_today - 30 THEN 'now' ELSE 'before' END AS w
        FROM user_engagement_daily d JOIN admin_base_members() m ON m.id = d.user_id
       WHERE d.date >= v_today - 60 AND d.date < v_today
    ),
    did AS (
      SELECT CASE e.event_name WHEN 'vacancy_view' THEN 'opportunities' WHEN 'profile_view' THEN 'profiles' ELSE 'ai' END AS what, e.user_id AS id, e.created_at AS at
        FROM events e WHERE e.event_name IN ('vacancy_view', 'profile_view', 'hockia_ai_open') AND e.created_at >= v_today - 60 AND e.created_at < v_today
      UNION ALL SELECT 'applied', applicant_id, applied_at FROM opportunity_applications WHERE applied_at >= v_today - 60 AND applied_at < v_today
      -- Nobody applies without opening it: a view that was not recorded still counts.
      UNION ALL SELECT 'opportunities', applicant_id, applied_at FROM opportunity_applications WHERE applied_at >= v_today - 60 AND applied_at < v_today
      UNION ALL SELECT 'messages', sender_id, sent_at FROM messages WHERE sent_at >= v_today - 60 AND sent_at < v_today
      UNION ALL SELECT 'friends', requester_id, created_at FROM profile_friendships WHERE created_at >= v_today - 60 AND created_at < v_today
      UNION ALL SELECT 'posts', author_id, created_at FROM user_posts WHERE post_type IN ('text', 'question') AND created_at >= v_today - 60 AND created_at < v_today
    ),
    per AS MATERIALIZED (
      SELECT o.w, d.what, count(DISTINCT d.id) AS n
        FROM did d JOIN opened o ON o.id = d.id AND o.w = CASE WHEN d.at >= v_today - 30 THEN 'now' ELSE 'before' END
       GROUP BY o.w, d.what
    ),
    whats AS (SELECT unnest(ARRAY['opportunities', 'profiles', 'ai', 'applied', 'messages', 'friends', 'posts']) AS what),
    rows AS (
      SELECT v.w, jsonb_object_agg(k.what,
               CASE WHEN k.what = 'ai' AND v.w = 'before' AND v_today - 60 < c_ai_from THEN NULL
                    ELSE coalesce((SELECT per.n FROM per WHERE per.w = v.w AND per.what = k.what), 0) END)
             || jsonb_build_object('opened', (SELECT count(*) FROM opened o WHERE o.w = v.w)) AS j
        FROM (VALUES ('now'), ('before')) v(w) CROSS JOIN whats k GROUP BY v.w
    )
    SELECT (SELECT j FROM rows WHERE w = 'now'), (SELECT j FROM rows WHERE w = 'before') INTO v_doing, v_doing_before;
  EXCEPTION WHEN OTHERS THEN v_doing := NULL; v_doing_before := NULL;
  END;

  -- Phone notifications: of the members who used the app (not the browser),
  -- how many have them on, by platform. Today only: a device that turns them
  -- off is deleted, so there is no month before.
  -- App or browser: the rule of admin_get_users_summary's devices.
  BEGIN
    WITH active AS MATERIALIZED (
      SELECT DISTINCT d.user_id AS id FROM user_engagement_daily d JOIN admin_base_members() m ON m.id = d.user_id
       WHERE d.date >= v_today - 30 AND d.date < v_today
    ),
    app AS MATERIALIZED (
      SELECT DISTINCT ud.profile_id AS id, ud.platform
        FROM user_devices ud JOIN active a ON a.id = ud.profile_id
       WHERE ud.last_seen_at >= v_today - 30 AND ud.platform IN ('ios', 'android')
         AND CASE WHEN ud.surface IS NOT NULL THEN ud.surface = 'app'
                  WHEN ud.is_pwa OR ud.user_agent ~* '(instagram|fban|fbav|fb_iab|linkedin|gsa/|tiktok|line/)' THEN false
                  WHEN ud.platform = 'ios' THEN ud.user_agent NOT LIKE '%Safari/%'
                  ELSE ud.user_agent LIKE '%; wv)%' END
         AND NOT (ud.surface IS NULL AND EXISTS (SELECT 1 FROM user_devices o WHERE o.profile_id = ud.profile_id AND o.platform = ud.platform AND o.surface IS NOT NULL))
    ),
    judged AS (
      SELECT app.id, app.platform,
             coalesce(p.notify_push, true) AND EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.profile_id = app.id AND s.platform = app.platform) AS has_push
        FROM app JOIN profiles p ON p.id = app.id
    )
    SELECT jsonb_build_object(
      'ios', jsonb_build_object('members', count(*) FILTER (WHERE platform = 'ios'), 'on', count(*) FILTER (WHERE platform = 'ios' AND has_push)),
      'android', jsonb_build_object('members', count(*) FILTER (WHERE platform = 'android'), 'on', count(*) FILTER (WHERE platform = 'android' AND has_push)),
      'before', NULL) INTO v_push
      FROM judged;
  EXCEPTION WHEN OTHERS THEN v_push := NULL;
  END;

  -- Hockia AI: searches that found nothing. Conversations are not searches.
  BEGIN
    WITH q AS (
      SELECT e.user_id, e.intent, e.result_count, e.created_at >= v_today - 30 AS recent
        FROM discovery_events e JOIN profiles p ON p.id = e.user_id
       WHERE e.created_at >= v_today - 60 AND e.created_at < v_today AND NOT coalesce(p.is_test_account, false)
    )
    SELECT jsonb_build_object(
      'since', c_ai_from,
      'searches', count(*) FILTER (WHERE recent AND intent = 'search'),
      'nothing', count(*) FILTER (WHERE recent AND intent = 'search' AND coalesce(result_count, 0) = 0),
      'people', count(DISTINCT user_id) FILTER (WHERE recent),
      'before', CASE WHEN v_today - 60 < c_ai_from THEN NULL ELSE jsonb_build_object(
        'searches', count(*) FILTER (WHERE NOT recent AND intent = 'search'),
        'nothing', count(*) FILTER (WHERE NOT recent AND intent = 'search' AND coalesce(result_count, 0) = 0),
        'people', count(DISTINCT user_id) FILTER (WHERE NOT recent)) END) INTO v_ai
      FROM q;
  EXCEPTION WHEN OTHERS THEN v_ai := NULL;
  END;

  -- Deleted accounts: reasons only. The comments stay on their own page.
  BEGIN
    WITH d AS MATERIALIZED (
      SELECT coalesce(f.reason, 'none') AS reason, coalesce(f.account_age_days = 0, false) AS same_day, f.created_at >= v_today - 30 AS recent
        FROM account_deletion_feedback f WHERE NOT f.is_test_account AND f.created_at >= v_today - 60 AND f.created_at < v_today
    )
    SELECT jsonb_build_object(
      'since', c_deletions_from,
      'total', (SELECT count(*) FROM d WHERE recent),
      'same_day', (SELECT count(*) FROM d WHERE recent AND same_day),
      'reasons', coalesce((SELECT jsonb_agg(jsonb_build_object('reason', r.reason, 'n', r.n) ORDER BY r.n DESC, r.reason)
                             FROM (SELECT reason, count(*) AS n FROM d WHERE recent GROUP BY reason) r), '[]'),
      'before', CASE WHEN v_today - 60 < c_deletions_from THEN NULL ELSE jsonb_build_object(
        'total', (SELECT count(*) FROM d WHERE NOT recent), 'same_day', (SELECT count(*) FROM d WHERE NOT recent AND same_day)) END) INTO v_deleted;
  EXCEPTION WHEN OTHERS THEN v_deleted := NULL;
  END;

  RETURN jsonb_build_object('read_at', now(), 'today', v_today, 'return', v_return, 'weeks', v_weeks, 'chats', v_chats,
    'doing', v_doing, 'doing_before', v_doing_before, 'push', v_push, 'ai', v_ai, 'deleted', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_usage_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_usage_summary() TO authenticated;

COMMENT ON FUNCTION public.admin_get_usage_summary() IS
  'New admin portal, Uso. Admin only. Counts with the 30 days before; null where there is no history. No names and nothing members wrote.';
