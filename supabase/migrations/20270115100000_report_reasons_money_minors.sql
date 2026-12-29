-- Two new reasons to report: "Asked for money" and "Someone under 18 is
-- involved" (founder 2026-12-25). The database takes them before any screen
-- offers them; installed apps keep their list.
--
-- 1. user_reports accepts money_request and minor_involved.
-- 2. Both are serious: a 24-hour limit in the admin portal.
-- 3. The queue shows violence and minors first, then the other serious ones.
-- 4. Seguridad gets the total of reports that say a minor is involved.
-- Nothing else in admin_get_safety() changed.
-- Probe: supabase/tests/security/report_reasons_money_minors.probe.sql
-- Rollback: supabase/rollbacks/20270115100000_report_reasons_money_minors.down.sql

ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_category_check;
ALTER TABLE public.user_reports ADD CONSTRAINT user_reports_category_check CHECK (category IN (
  'harassment', 'spam', 'inappropriate_content', 'impersonation', 'hate_speech', 'violence', 'misinformation', 'other',
  'money_request', 'minor_involved'
));

CREATE OR REPLACE FUNCTION public.admin_report_is_serious(p_category text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT p_category IN ('harassment', 'hate_speech', 'violence', 'impersonation', 'money_request', 'minor_involved')
$$;
REVOKE ALL ON FUNCTION public.admin_report_is_serious(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_report_rank(p_category text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN p_category IN ('violence', 'minor_involved') THEN 0
              WHEN public.admin_report_is_serious(p_category) THEN 1
              ELSE 2 END
$$;
REVOKE ALL ON FUNCTION public.admin_report_rank(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_safety()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_today date := (timezone('utc', now()))::date;
  v_reports jsonb; v_watch jsonb; v_spam jsonb; v_places jsonb; v_blocks jsonb; v_totals jsonb; v_controls jsonb; v_legal jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  -- Reports waiting: violence and minors first, then the other serious ones,
  -- then oldest first. No names, no text.
  BEGIN
    SELECT jsonb_build_object(
      'pending', (SELECT count(*) FROM user_reports r WHERE r.status = 'pending'),
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'id', r.id, 'category', r.category,
                 'place', admin_report_place(r.content_type, r.reason),
                 'serious', admin_report_is_serious(r.category),
                 'created_at', r.created_at)
               ORDER BY admin_report_rank(r.category), r.created_at, r.id)
        FROM (SELECT * FROM user_reports x WHERE x.status = 'pending'
              ORDER BY admin_report_rank(x.category), x.created_at, x.id LIMIT 50) r), '[]'::jsonb)
    ) INTO v_reports;
  EXCEPTION WHEN OTHERS THEN v_reports := NULL;
  END;

  -- Worth a look.
  BEGIN
    WITH w AS MATERIALIZED (SELECT * FROM admin_base_watch_accounts())
    SELECT jsonb_build_object(
      'red', (SELECT count(*) FROM w WHERE tier = 'red'),
      'yellow', (SELECT count(*) FROM w WHERE tier = 'yellow'),
      'yellow_repeated', (SELECT count(*) FROM w WHERE tier = 'yellow' AND same_message_to >= 5),
      'yellow_blocked', (SELECT count(*) FROM w WHERE tier = 'yellow' AND blocked_by >= 2),
      'yellow_limit', (SELECT count(*) FROM w WHERE tier = 'yellow' AND limit_later),
      'yellow_harsh', (SELECT count(*) FROM w WHERE tier = 'yellow' AND harsh_blocks > 0),
      'grey', (SELECT count(*) FROM w WHERE tier = 'grey'),
      'grey_publishers', (SELECT count(*) FROM w JOIN profiles p ON p.id = w.user_id
                           WHERE w.tier = 'grey' AND p.role IN ('club', 'coach')
                             AND EXISTS (SELECT 1 FROM opportunities o WHERE o.club_id = p.id AND o.status = 'open' AND o.taken_down_at IS NULL)),
      'missing_birth_date', (SELECT count(*) FROM profiles p
                              WHERE NOT coalesce(p.is_test_account, false)
                                AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
                                AND public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since)),
      'harsh_blocks_30d', (SELECT count(*) FROM user_blocks b
                            JOIN profiles bp ON bp.id = b.blocker_id AND NOT coalesce(bp.is_test_account, false)
                            WHERE b.created_at >= v_now - interval '30 days'
                              AND b.reason IN ('harassment', 'spam', 'inappropriate', 'fake_profile'))
    ) INTO v_watch;
  EXCEPTION WHEN OTHERS THEN v_watch := NULL;
  END;

  -- Spam: accounts by their first signal, per 7-day block ending yesterday.
  BEGIN
    WITH blocks AS (
      SELECT g AS pos, v_today - 7 * g AS starts, v_today - 7 * (g - 1) AS ends FROM generate_series(1, 7) g
    ),
    firsts AS (
      SELECT s.user_id, min(s.first_seen_at) AS first_at
      FROM spam_signals s JOIN profiles p ON p.id = s.user_id
      WHERE NOT coalesce(p.is_test_account, false)
      GROUP BY s.user_id
    ),
    recent AS (
      SELECT s.user_id,
             bool_or(s.kind = 'daily_limit') AS has_limit,
             bool_or(s.kind = 'repeated_first_message') AS has_repeated,
             bool_and(s.kind = 'daily_limit' AND s.last_seen_at <= p.created_at + interval '7 days') AS only_first_week
      FROM spam_signals s JOIN profiles p ON p.id = s.user_id
      WHERE s.last_seen_at >= v_now - interval '30 days' AND NOT coalesce(p.is_test_account, false)
      GROUP BY s.user_id
    )
    SELECT jsonb_build_object(
      'blocks', (SELECT jsonb_agg(jsonb_build_object('starts', b.starts,
                   'n', (SELECT count(*) FROM firsts f WHERE f.first_at::date >= b.starts AND f.first_at::date < b.ends)) ORDER BY b.pos DESC)
                 FROM blocks b),
      'writers_7d', (SELECT count(DISTINCT m.sender_id) FROM messages m JOIN profiles p ON p.id = m.sender_id
                      WHERE m.sent_at >= (v_today - 7)::timestamptz AND m.sent_at < v_today::timestamptz
                        AND NOT coalesce(p.is_test_account, false)),
      'accounts_30d', (SELECT count(*) FROM recent),
      'daily_limit_30d', (SELECT count(*) FROM recent WHERE has_limit),
      'repeated_30d', (SELECT count(*) FROM recent WHERE has_repeated),
      'first_week_only_30d', (SELECT count(*) FROM recent WHERE only_first_week)
    ) INTO v_spam;
  EXCEPTION WHEN OTHERS THEN v_spam := NULL;
  END;

  -- What gets reported, since the start.
  BEGIN
    SELECT jsonb_build_object(
      'profile', count(*) FILTER (WHERE x.place = 'profile'),
      'post', count(*) FILTER (WHERE x.place = 'post'),
      'chat', count(*) FILTER (WHERE x.place = 'chat'),
      'opportunity', count(*) FILTER (WHERE x.place = 'opportunity'),
      'offer', count(*) FILTER (WHERE x.place = 'offer')
    ) INTO v_places
    FROM (SELECT admin_report_place(r.content_type, r.reason) AS place FROM user_reports r) x;
  EXCEPTION WHEN OTHERS THEN v_places := NULL;
  END;

  -- Blocks. Never who blocked whom on this page. Blocks made by test accounts
  -- are left out.
  BEGIN
    WITH real_blocks AS (
      SELECT b.* FROM user_blocks b JOIN profiles bp ON bp.id = b.blocker_id AND NOT coalesce(bp.is_test_account, false)
    )
    SELECT jsonb_build_object(
      'by_admin', (SELECT count(*) FROM profiles p WHERE coalesce(p.is_blocked, false) AND NOT coalesce(p.is_test_account, false)),
      'by_admin_with_reason', (SELECT count(*) FROM profiles p WHERE coalesce(p.is_blocked, false) AND NOT coalesce(p.is_test_account, false)
                                 AND nullif(btrim(coalesce(p.blocked_reason, '')), '') IS NOT NULL),
      'member_blocked_accounts', (SELECT count(DISTINCT b.blocked_id) FROM real_blocks b),
      'member_blocked_accounts_30d', (SELECT count(DISTINCT b.blocked_id) FROM real_blocks b WHERE b.created_at >= v_now - interval '30 days'),
      'member_blocks', (SELECT count(*) FROM real_blocks b),
      'reasons', coalesce((SELECT jsonb_object_agg(x.reason, x.n) FROM (
                    SELECT coalesce(b.reason, 'none') AS reason, count(*) AS n FROM real_blocks b GROUP BY 1) x), '{}'::jsonb)
    ) INTO v_blocks;
  EXCEPTION WHEN OTHERS THEN v_blocks := NULL;
  END;

  -- Other totals. Numbers only.
  BEGIN
    SELECT jsonb_build_object(
      'takedowns_90d', (SELECT count(*) FROM content_takedowns t WHERE t.created_at >= v_now - interval '90 days' AND t.restored_at IS NULL),
      'frozen_minors', (SELECT count(*) FROM profiles p WHERE p.frozen_minor_at IS NOT NULL AND NOT coalesce(p.is_test_account, false)),
      'waitlist', (SELECT count(*) FROM juniors_waitlist),
      'terms_version', admin_current_terms_version(),
      'terms_not_accepted', (SELECT count(*) FROM admin_base_members() m
                              WHERE NOT EXISTS (
                                SELECT 1 FROM terms_acceptance t
                                 WHERE t.user_id = m.id AND t.version = admin_current_terms_version()))
    ) INTO v_totals;
  EXCEPTION WHEN OTHERS THEN v_totals := NULL;
  END;

  -- Other controls. "Shared device or network" is read by its own function
  -- (admin_get_shared_devices): it scans the events table, and a slow read
  -- there must not lose this page.
  BEGIN
    WITH pubs AS (
      SELECT DISTINCT p.id, coalesce(p.is_verified, false) AS verified
      FROM opportunities o JOIN profiles p ON p.id = o.club_id
      WHERE o.status = 'open' AND o.taken_down_at IS NULL
        AND p.role IN ('club', 'coach')
        AND NOT coalesce(p.is_test_account, false) AND NOT coalesce(p.is_blocked, false)
    )
    SELECT jsonb_build_object(
      'publishers_open', (SELECT count(*) FROM pubs),
      'publishers_unverified', (SELECT count(*) FROM pubs WHERE NOT verified),
      'left_bad_experience_90d', (SELECT count(*) FROM account_deletion_feedback f
                                   WHERE f.reason = 'bad_experience' AND f.created_at >= v_now - interval '90 days'
                                     AND NOT coalesce(f.is_test_account, false))
    ) INTO v_controls;
  EXCEPTION WHEN OTHERS THEN v_controls := NULL;
  END;

  -- Totals Legal asked for.
  BEGIN
    WITH done AS (
      SELECT r.category, r.created_at, r.reviewed_at,
             CASE WHEN admin_report_is_serious(r.category) THEN interval '24 hours' ELSE interval '3 days' END AS target
      FROM user_reports r WHERE r.status <> 'pending' AND r.reviewed_at IS NOT NULL
    )
    SELECT jsonb_build_object(
      'reviewed', (SELECT count(*) FROM done),
      'reviewed_in_time', (SELECT count(*) FROM done d WHERE d.reviewed_at <= d.created_at + d.target),
      'median_review_hours', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM d.reviewed_at - d.created_at)) / 3600)::numeric, 1) FROM done d),
      'violence_reports', (SELECT count(*) FROM user_reports r WHERE r.category = 'violence'),
      -- What the person chose, not confirmed cases.
      'minor_reports', (SELECT count(*) FROM user_reports r WHERE r.category = 'minor_involved'),
      'reports_total', (SELECT count(*) FROM user_reports)
    ) INTO v_legal;
  EXCEPTION WHEN OTHERS THEN v_legal := NULL;
  END;

  RETURN jsonb_build_object(
    'read_at', v_now, 'today', v_today,
    'reports', v_reports, 'watch', v_watch, 'spam', v_spam, 'places', v_places,
    'blocks', v_blocks, 'totals', v_totals, 'controls', v_controls, 'legal', v_legal
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_safety() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_safety() TO authenticated;
