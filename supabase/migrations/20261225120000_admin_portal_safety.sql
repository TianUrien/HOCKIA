-- Admin portal, slice A part 2: Seguridad.
--
-- One read for the page (admin_get_safety), one for the list of accounts to
-- look at, one for a report's detail, and two writes: act on a report, and
-- mark an account as looked at. Every opening of a report or of the list, and
-- every decision, is written to admin_audit_logs.
--
-- Rules the page relies on (docs/design-handoff/decisions.md, 2026-12-25):
--   * Serious reports (harassment, hate speech, violence, impersonation) have
--     a 24 hour target; the rest 3 days. Internal targets only.
--   * A chat report is stored by today's apps as a profile report whose text
--     starts with "[Chat <id>]"; a brand offer with "[Offer <id>]". They are
--     counted as chats and offers here, and the tag is never shown.
--   * Private chat text is never returned. spam_signals.sample_text is never
--     returned.
--   * A block has its own exception block: a failed read is null ("No se pudo
--     leer" on the page), never 0.

-- ---------------------------------------------------------------------------
-- The reason an admin gave stays with the report.
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_reports ADD COLUMN IF NOT EXISTS admin_note text;
ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_admin_note_check;
ALTER TABLE public.user_reports ADD CONSTRAINT user_reports_admin_note_check CHECK (admin_note IS NULL OR char_length(admin_note) <= 1000);

-- ---------------------------------------------------------------------------
-- "Looked at" state for accounts with signals. Server only.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.watch_account_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  verdict text NOT NULL CHECK (verdict IN ('not_spam', 'looked')),
  note text NOT NULL CHECK (char_length(btrim(note)) BETWEEN 3 AND 500),
  admin_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS watch_account_reviews_user_idx ON public.watch_account_reviews (user_id, created_at DESC);
ALTER TABLE public.watch_account_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.watch_account_reviews FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Where a report points, from what today's apps send.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_report_place(p_content_type text, p_reason text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_reason ~ '^\[Chat [0-9a-fA-F-]{8,}\]' THEN 'chat'
    WHEN p_reason ~ '^\[Offer [0-9a-fA-F-]{8,}\]' THEN 'offer'
    WHEN p_content_type = 'user' THEN 'profile'
    WHEN p_content_type = 'opportunity' THEN 'opportunity'
    ELSE 'post'
  END
$$;
REVOKE ALL ON FUNCTION public.admin_report_place(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_report_is_serious(p_category text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT p_category IN ('harassment', 'hate_speech', 'violence', 'impersonation')
$$;
REVOKE ALL ON FUNCTION public.admin_report_is_serious(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Accounts to look at, last 30 days. Members not blocked, not test, and not
-- looked at since their newest signal.
--   red:    wrote first to 10 or more people and fewer than 1 in 5 answered
--   yellow: same first message to 5 or more people; or blocked by 2 or more
--           members; or reached the daily limit after their first week
--   grey:   only signal is the daily limit inside the first 7 days
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_base_watch_accounts()
RETURNS TABLE (
  user_id uuid,
  tier text,
  wrote_to integer,
  answered integer,
  same_message_to integer,
  limit_refusals integer,
  limit_first_week boolean,
  limit_later boolean,
  blocked_by integer,
  last_signal_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH since AS (SELECT timezone('utc', now()) - interval '30 days' AS t),
  wrote AS (
    SELECT l.user_id,
           count(DISTINCT l.other_user_id)::int AS wrote_to,
           count(DISTINCT l.other_user_id) FILTER (WHERE EXISTS (
             SELECT 1 FROM messages m WHERE m.conversation_id = l.conversation_id AND m.sender_id = l.other_user_id
           ))::int AS answered,
           max(l.created_at) AS last_at
    FROM new_conversation_log l, since
    WHERE l.created_at >= since.t AND l.other_user_id IS NOT NULL
    GROUP BY l.user_id
  ),
  repeated AS (
    SELECT s.user_id, max(greatest(coalesce(s.identical_count, 0), 0))::int AS same_to, max(s.last_seen_at) AS last_at
    FROM spam_signals s, since
    WHERE s.kind = 'repeated_first_message' AND s.last_seen_at >= since.t
    GROUP BY s.user_id
  ),
  lim AS (
    SELECT s.user_id,
           sum(coalesce(s.refusal_count, 0))::int AS refusals,
           bool_or(s.last_seen_at <= p.created_at + interval '7 days') AS first_week,
           bool_or(s.last_seen_at > p.created_at + interval '7 days') AS later,
           max(s.last_seen_at) AS last_at
    FROM spam_signals s JOIN profiles p ON p.id = s.user_id, since
    WHERE s.kind = 'daily_limit' AND s.last_seen_at >= since.t
    GROUP BY s.user_id
  ),
  blocked AS (
    SELECT b.blocked_id AS user_id, count(DISTINCT b.blocker_id)::int AS by_n, max(b.created_at) AS last_at
    FROM user_blocks b
    GROUP BY b.blocked_id
  ),
  ids AS (
    SELECT user_id FROM wrote WHERE wrote_to >= 10 AND answered * 5 < wrote_to
    UNION SELECT user_id FROM repeated WHERE same_to >= 5
    UNION SELECT user_id FROM lim
    UNION SELECT user_id FROM blocked WHERE by_n >= 2
  ),
  facts AS (
    SELECT i.user_id,
           coalesce(w.wrote_to, 0) AS wrote_to, coalesce(w.answered, 0) AS answered,
           coalesce(r.same_to, 0) AS same_to,
           coalesce(l.refusals, 0) AS refusals, coalesce(l.first_week, false) AS first_week, coalesce(l.later, false) AS later,
           coalesce(b.by_n, 0) AS by_n,
           (coalesce(w.wrote_to, 0) >= 10 AND coalesce(w.answered, 0) * 5 < coalesce(w.wrote_to, 0)) AS is_red,
           (coalesce(r.same_to, 0) >= 5 OR coalesce(b.by_n, 0) >= 2 OR coalesce(l.later, false)) AS is_yellow,
           greatest(
             CASE WHEN coalesce(w.wrote_to, 0) >= 10 AND coalesce(w.answered, 0) * 5 < coalesce(w.wrote_to, 0) THEN w.last_at END,
             CASE WHEN coalesce(r.same_to, 0) >= 5 THEN r.last_at END,
             l.last_at,
             CASE WHEN coalesce(b.by_n, 0) >= 2 THEN b.last_at END
           ) AS last_signal_at
    FROM ids i
    LEFT JOIN wrote w ON w.user_id = i.user_id
    LEFT JOIN repeated r ON r.user_id = i.user_id
    LEFT JOIN lim l ON l.user_id = i.user_id
    LEFT JOIN blocked b ON b.user_id = i.user_id
  )
  SELECT f.user_id,
         CASE WHEN f.is_red THEN 'red' WHEN f.is_yellow THEN 'yellow' ELSE 'grey' END,
         f.wrote_to, f.answered, f.same_to, f.refusals, f.first_week, f.later, f.by_n, f.last_signal_at
  FROM facts f
  JOIN profiles p ON p.id = f.user_id
  WHERE NOT coalesce(p.is_blocked, false)
    AND NOT coalesce(p.is_test_account, false)
    AND NOT EXISTS (
      SELECT 1 FROM watch_account_reviews v
      WHERE v.user_id = f.user_id AND v.created_at >= f.last_signal_at
    )
$$;
REVOKE ALL ON FUNCTION public.admin_base_watch_accounts() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The page.
-- ---------------------------------------------------------------------------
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

  -- Reports waiting: serious first, then oldest first. No names, no text.
  BEGIN
    SELECT jsonb_build_object(
      'pending', (SELECT count(*) FROM user_reports r WHERE r.status = 'pending'),
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'id', r.id, 'category', r.category,
                 'place', admin_report_place(r.content_type, r.reason),
                 'serious', admin_report_is_serious(r.category),
                 'created_at', r.created_at)
               ORDER BY admin_report_is_serious(r.category) DESC, r.created_at, r.id)
        FROM (SELECT * FROM user_reports x WHERE x.status = 'pending'
              ORDER BY admin_report_is_serious(x.category) DESC, x.created_at, x.id LIMIT 50) r), '[]'::jsonb)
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
      'grey', (SELECT count(*) FROM w WHERE tier = 'grey'),
      'grey_publishers', (SELECT count(*) FROM w JOIN profiles p ON p.id = w.user_id
                           WHERE w.tier = 'grey' AND p.role IN ('club', 'coach')
                             AND EXISTS (SELECT 1 FROM opportunities o WHERE o.club_id = p.id AND o.status = 'open' AND o.taken_down_at IS NULL)),
      'missing_birth_date', (SELECT count(*) FROM profiles p
                              WHERE NOT coalesce(p.is_test_account, false)
                                AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
                                AND public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since)),
      'harsh_blocks_30d', (SELECT count(*) FROM user_blocks b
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

  -- Blocks. Never who blocked whom on this page.
  BEGIN
    SELECT jsonb_build_object(
      'by_admin', (SELECT count(*) FROM profiles p WHERE coalesce(p.is_blocked, false) AND NOT coalesce(p.is_test_account, false)),
      'by_admin_with_reason', (SELECT count(*) FROM profiles p WHERE coalesce(p.is_blocked, false) AND NOT coalesce(p.is_test_account, false)
                                 AND nullif(btrim(coalesce(p.blocked_reason, '')), '') IS NOT NULL),
      'member_blocked_accounts', (SELECT count(DISTINCT b.blocked_id) FROM user_blocks b),
      'member_blocked_accounts_30d', (SELECT count(DISTINCT b.blocked_id) FROM user_blocks b WHERE b.created_at >= v_now - interval '30 days'),
      'member_blocks', (SELECT count(*) FROM user_blocks b),
      'reasons', coalesce((SELECT jsonb_object_agg(x.reason, x.n) FROM (
                    SELECT coalesce(b.reason, 'none') AS reason, count(*) AS n FROM user_blocks b GROUP BY 1) x), '{}'::jsonb)
    ) INTO v_blocks;
  EXCEPTION WHEN OTHERS THEN v_blocks := NULL;
  END;

  -- Other totals. Numbers only.
  BEGIN
    SELECT jsonb_build_object(
      'takedowns_90d', (SELECT count(*) FROM content_takedowns t WHERE t.created_at >= v_now - interval '90 days'),
      'frozen_minors', (SELECT count(*) FROM profiles p WHERE p.frozen_minor_at IS NOT NULL AND NOT coalesce(p.is_test_account, false)),
      'waitlist', (SELECT count(*) FROM juniors_waitlist),
      'terms_version', (SELECT t.version FROM terms_acceptance t ORDER BY t.accepted_at DESC LIMIT 1),
      'terms_not_accepted', (SELECT count(*) FROM admin_base_members() m
                              WHERE NOT EXISTS (
                                SELECT 1 FROM terms_acceptance t
                                 WHERE t.user_id = m.id
                                   AND t.version = (SELECT t2.version FROM terms_acceptance t2 ORDER BY t2.accepted_at DESC LIMIT 1)))
    ) INTO v_totals;
  EXCEPTION WHEN OTHERS THEN v_totals := NULL;
  END;

  -- Other controls. "Shared device or network" is null: nothing is recorded
  -- today that would let it be computed, and a 0 would be a false comfort.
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
      'shared_device', NULL,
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

-- ---------------------------------------------------------------------------
-- The list behind "Conviene mirar". Opening it is logged. Numbers and
-- signals only: never message text, never who blocked.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_watch_accounts()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'profile_id', w.user_id, 'name', p.full_name, 'role', p.role, 'tier', w.tier,
           'joined_at', p.created_at,
           'wrote_to', w.wrote_to, 'answered', w.answered,
           'same_message_to', w.same_message_to,
           'limit_refusals', w.limit_refusals, 'limit_first_week', w.limit_first_week, 'limit_later', w.limit_later,
           'blocked_by', w.blocked_by,
           'block_reasons', (SELECT coalesce(jsonb_object_agg(x.reason, x.n), '{}'::jsonb) FROM (
                               SELECT coalesce(b.reason, 'none') AS reason, count(*) AS n
                               FROM user_blocks b WHERE b.blocked_id = w.user_id GROUP BY 1) x),
           'open_opportunities', (SELECT count(*) FROM opportunities o
                                   WHERE o.club_id = w.user_id AND o.status = 'open' AND o.taken_down_at IS NULL))
         ORDER BY CASE w.tier WHEN 'red' THEN 0 WHEN 'yellow' THEN 1 ELSE 2 END, w.last_signal_at DESC, w.user_id), '[]'::jsonb)
    INTO v_rows
    FROM admin_base_watch_accounts() w JOIN profiles p ON p.id = w.user_id;

  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'open_watch_accounts', 'safety', auth.uid(), jsonb_build_object('accounts', jsonb_array_length(v_rows)));

  RETURN jsonb_build_object('read_at', timezone('utc', now()), 'rows', v_rows);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_watch_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_watch_accounts() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_mark_watch_account(p_user_id uuid, p_verdict text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_note text := btrim(coalesce(p_note, ''));
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  IF p_verdict NOT IN ('not_spam', 'looked') THEN
    RAISE EXCEPTION 'Invalid verdict';
  END IF;
  IF char_length(v_note) < 3 OR char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'A reason of 3 to 500 characters is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = p_user_id) THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  INSERT INTO watch_account_reviews (user_id, verdict, note, admin_id) VALUES (p_user_id, p_verdict, v_note, auth.uid());
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'mark_watch_account', 'profile', p_user_id, jsonb_build_object('verdict', p_verdict, 'note', v_note));

  RETURN jsonb_build_object('success', true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_mark_watch_account(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_watch_account(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- One report. Opening it is logged. The reporter's own words, never a chat.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_report_detail(p_report_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_place text;
  v_target jsonb;
  v_takedown boolean := false;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;
  v_place := admin_report_place(r.content_type, r.reason);

  SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role, 'blocked', coalesce(p.is_blocked, false))
    INTO v_target FROM profiles p WHERE p.id = r.target_id;

  -- Content an admin can hide from here. An opportunity is taken down from
  -- its own admin page, where telling the publisher is chosen case by case.
  IF v_place = 'post' AND r.content_id IS NOT NULL THEN
    v_takedown := r.content_type IN ('post', 'comment', 'profile_comment', 'feed_item', 'feed_item_comment', 'video');
  END IF;

  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'open_report', 'report', p_report_id, jsonb_build_object('place', v_place));

  RETURN jsonb_build_object(
    'id', r.id, 'category', r.category, 'place', v_place, 'status', r.status,
    'serious', admin_report_is_serious(r.category),
    'created_at', r.created_at, 'reviewed_at', r.reviewed_at, 'admin_note', r.admin_note,
    'words', btrim(regexp_replace(r.reason, '^\[(Chat|Offer) [0-9a-fA-F-]{8,}\]\s*', '')),
    'content_type', r.content_type,
    'content_id', CASE WHEN v_place IN ('post', 'opportunity') THEN r.content_id END,
    'target', v_target,
    'target_deleted', (r.target_deleted_at IS NOT NULL OR v_target IS NULL),
    'reporter_deleted', (r.reporter_deleted_at IS NOT NULL OR r.reporter_id IS NULL),
    'can_block', (v_target IS NOT NULL AND NOT coalesce((v_target->>'blocked')::boolean, false) AND r.target_id <> auth.uid()),
    'can_takedown', v_takedown
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_report_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_report_detail(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Decide a report, in one transaction: block the account, hide the content,
-- or close with no action. A reason is always required and stays with the
-- report and in the audit log.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_act_on_report(p_report_id uuid, p_action text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_result jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  IF p_action NOT IN ('block', 'takedown', 'close') THEN
    RAISE EXCEPTION 'Invalid action';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'A reason of 3 to 1000 characters is required';
  END IF;

  SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'This report was already reviewed';
  END IF;

  IF p_action = 'block' THEN
    IF r.target_id IS NULL OR NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = r.target_id) THEN
      RAISE EXCEPTION 'The reported account no longer exists';
    END IF;
    PERFORM public.admin_block_user(r.target_id, v_reason);
    PERFORM public.admin_resolve_report(p_report_id, 'resolved', v_reason);
  ELSIF p_action = 'takedown' THEN
    IF r.content_id IS NULL OR r.content_type NOT IN ('post', 'comment', 'profile_comment', 'feed_item', 'feed_item_comment', 'video') THEN
      RAISE EXCEPTION 'This report has no content that can be hidden from here';
    END IF;
    v_result := public.admin_takedown_content(r.content_type, r.content_id, p_report_id, v_reason, false, NULL);
    -- Already hidden before: the takedown resolves nothing, so close it here.
    IF NOT coalesce((v_result->>'taken_down')::boolean, false) THEN
      PERFORM public.admin_resolve_report(p_report_id, 'resolved', v_reason);
    END IF;
  ELSE
    PERFORM public.admin_resolve_report(p_report_id, 'dismissed', v_reason);
  END IF;

  UPDATE user_reports SET admin_note = v_reason WHERE id = p_report_id;

  RETURN jsonb_build_object('success', true, 'action', p_action);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_act_on_report(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_act_on_report(uuid, text, text) TO authenticated;

-- Copying the totals for Legal is logged.
CREATE OR REPLACE FUNCTION public.admin_log_safety_copy()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'copy_safety_totals', 'safety', auth.uid(), '{}'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_log_safety_copy() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_log_safety_copy() TO authenticated;
