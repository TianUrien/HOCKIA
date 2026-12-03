-- ─────────────────────────────────────────────────────────────────────
-- hockia_ai_feedback: thumbs up / down on a Hockia AI answer
-- ─────────────────────────────────────────────────────────────────────
-- Until now a bad Hockia AI answer was only visible by reading
-- discovery_events by hand. Members can now rate each answer in the chat;
-- a thumbs down may carry a reason and a short note. The admin portal reads
-- the totals and the rows through admin_get_hockia_ai_feedback.
--
--   - One row per (member, answer). `message_id` is the chat's own id for
--     the answer; rating again replaces the row, tapping the same thumb
--     again deletes it.
--   - `question` and `answer` are a snapshot of what the member saw, so an
--     admin can judge the answer without rebuilding the conversation. The
--     answer text can name other members (search results), so the table is
--     readable only by its author and, through the DEFINER RPC, by platform
--     admins.
--   - Rows leave with the member (ON DELETE CASCADE).

BEGIN;

CREATE TABLE IF NOT EXISTS public.hockia_ai_feedback (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_id   TEXT NOT NULL CHECK (char_length(message_id) BETWEEN 1 AND 80),
  rating       TEXT NOT NULL CHECK (rating IN ('up', 'down')),
  reason       TEXT NULL CHECK (reason IN ('wrong', 'not_asked', 'vague', 'other')),
  comment      TEXT NULL CHECK (char_length(comment) <= 500),
  question     TEXT NULL CHECK (char_length(question) <= 1000),
  answer       TEXT NULL CHECK (char_length(answer) <= 2000),
  answer_kind  TEXT NULL CHECK (char_length(answer_kind) <= 40),
  language     TEXT NULL CHECK (char_length(language) <= 10),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT hockia_ai_feedback_reason_only_on_down CHECK (rating = 'down' OR (reason IS NULL AND comment IS NULL))
);

COMMENT ON TABLE public.hockia_ai_feedback IS
  'Member thumbs up/down on one Hockia AI answer, with the question and answer as shown. One row per (user, message). Read by admins via admin_get_hockia_ai_feedback.';

CREATE UNIQUE INDEX IF NOT EXISTS hockia_ai_feedback_user_message_unique
  ON public.hockia_ai_feedback (user_id, message_id);

CREATE INDEX IF NOT EXISTS hockia_ai_feedback_created_idx
  ON public.hockia_ai_feedback (created_at DESC);

CREATE OR REPLACE FUNCTION public.set_hockia_ai_feedback_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_hockia_ai_feedback_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hockia_ai_feedback_updated_at_trigger ON public.hockia_ai_feedback;
CREATE TRIGGER hockia_ai_feedback_updated_at_trigger
  BEFORE UPDATE ON public.hockia_ai_feedback
  FOR EACH ROW
  EXECUTE FUNCTION public.set_hockia_ai_feedback_updated_at();

-- ── RLS: a member reads and writes only their own ratings ────────────
ALTER TABLE public.hockia_ai_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hockia_ai_feedback_read_own" ON public.hockia_ai_feedback;
CREATE POLICY "hockia_ai_feedback_read_own"
  ON public.hockia_ai_feedback FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "hockia_ai_feedback_insert_own" ON public.hockia_ai_feedback;
CREATE POLICY "hockia_ai_feedback_insert_own"
  ON public.hockia_ai_feedback FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "hockia_ai_feedback_update_own" ON public.hockia_ai_feedback;
CREATE POLICY "hockia_ai_feedback_update_own"
  ON public.hockia_ai_feedback FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "hockia_ai_feedback_delete_own" ON public.hockia_ai_feedback;
CREATE POLICY "hockia_ai_feedback_delete_own"
  ON public.hockia_ai_feedback FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "hockia_ai_feedback_service_role_all" ON public.hockia_ai_feedback;
CREATE POLICY "hockia_ai_feedback_service_role_all"
  ON public.hockia_ai_feedback FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON TABLE public.hockia_ai_feedback FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hockia_ai_feedback TO authenticated;
GRANT ALL ON TABLE public.hockia_ai_feedback TO service_role;

-- ── admin_get_hockia_ai_feedback ─────────────────────────────────────
-- One payload for the admin page: totals for the window, splits, a daily
-- series and a page of rows. `answered` is the number of answers Hockia AI
-- gave in the same window (discovery_events without an error), the base for
-- the share of answers that got a rating. Test accounts are left out of
-- every number unless p_exclude_test is false.
CREATE OR REPLACE FUNCTION public.admin_get_hockia_ai_feedback(
  p_days INT DEFAULT 30,
  p_rating TEXT DEFAULT NULL,   -- 'up' | 'down' | NULL (all), filters the rows only
  p_limit INT DEFAULT 50,
  p_offset INT DEFAULT 0,
  p_exclude_test BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_since TIMESTAMPTZ;
  v_summary JSONB;
  v_by_reason JSONB;
  v_by_kind JSONB;
  v_by_role JSONB;
  v_daily JSONB;
  v_rows JSONB;
  v_rows_total INT;
  v_answered INT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_rating IS NOT NULL AND p_rating NOT IN ('up', 'down') THEN
    RAISE EXCEPTION 'p_rating must be ''up'', ''down'', or NULL';
  END IF;

  IF p_days IS NULL OR p_days < 1 THEN p_days := 30; END IF;
  IF p_days > 365 THEN p_days := 365; END IF;
  IF p_limit IS NULL OR p_limit < 1 THEN p_limit := 1; END IF;
  IF p_limit > 200 THEN p_limit := 200; END IF;
  IF p_offset IS NULL OR p_offset < 0 THEN p_offset := 0; END IF;

  v_since := now() - make_interval(days => p_days);

  CREATE TEMP TABLE _haf ON COMMIT DROP AS
  SELECT f.*, p.full_name AS member_name, p.role AS member_role
  FROM public.hockia_ai_feedback f
  JOIN public.profiles p ON p.id = f.user_id
  WHERE f.created_at >= v_since
    AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false);

  SELECT COUNT(*)::INT INTO v_answered
  FROM public.discovery_events e
  LEFT JOIN public.profiles p ON p.id = e.user_id
  WHERE e.created_at >= v_since
    AND e.error_message IS NULL
    AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false);

  SELECT jsonb_build_object(
    'total', COUNT(*)::INT,
    'up', COUNT(*) FILTER (WHERE rating = 'up')::INT,
    'down', COUNT(*) FILTER (WHERE rating = 'down')::INT,
    'members', COUNT(DISTINCT user_id)::INT,
    'with_comment', COUNT(*) FILTER (WHERE comment IS NOT NULL)::INT,
    'answered', v_answered
  ) INTO v_summary FROM _haf;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('reason', reason, 'count', n) ORDER BY n DESC), '[]'::jsonb)
  INTO v_by_reason
  FROM (SELECT COALESCE(reason, 'none') AS reason, COUNT(*)::INT AS n FROM _haf WHERE rating = 'down' GROUP BY 1) s;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'up', up, 'down', down) ORDER BY (up + down) DESC), '[]'::jsonb)
  INTO v_by_kind
  FROM (
    SELECT COALESCE(answer_kind, 'unknown') AS kind,
           COUNT(*) FILTER (WHERE rating = 'up')::INT AS up,
           COUNT(*) FILTER (WHERE rating = 'down')::INT AS down
    FROM _haf GROUP BY 1
  ) s;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('role', role, 'up', up, 'down', down) ORDER BY (up + down) DESC), '[]'::jsonb)
  INTO v_by_role
  FROM (
    SELECT COALESCE(member_role, 'unknown') AS role,
           COUNT(*) FILTER (WHERE rating = 'up')::INT AS up,
           COUNT(*) FILTER (WHERE rating = 'down')::INT AS down
    FROM _haf GROUP BY 1
  ) s;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('day', day, 'up', up, 'down', down) ORDER BY day), '[]'::jsonb)
  INTO v_daily
  FROM (
    SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'utc'), 'YYYY-MM-DD') AS day,
           COUNT(*) FILTER (WHERE rating = 'up')::INT AS up,
           COUNT(*) FILTER (WHERE rating = 'down')::INT AS down
    FROM _haf GROUP BY 1
  ) s;

  SELECT COUNT(*)::INT INTO v_rows_total FROM _haf WHERE p_rating IS NULL OR rating = p_rating;

  SELECT COALESCE(jsonb_agg(to_jsonb(sub) ORDER BY sub.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT id, rating, reason, comment, question, answer, answer_kind, language,
           created_at, user_id, member_name, member_role
    FROM _haf
    WHERE p_rating IS NULL OR rating = p_rating
    ORDER BY created_at DESC
    LIMIT p_limit OFFSET p_offset
  ) sub;

  DROP TABLE _haf;

  RETURN jsonb_build_object(
    'days', p_days,
    'summary', v_summary,
    'by_reason', v_by_reason,
    'by_kind', v_by_kind,
    'by_role', v_by_role,
    'daily', v_daily,
    'rows', v_rows,
    'rows_total', v_rows_total,
    'limit', p_limit,
    'offset', p_offset,
    'rating_filter', p_rating
  );
END;
$$;

COMMENT ON FUNCTION public.admin_get_hockia_ai_feedback(INT, TEXT, INT, INT, BOOLEAN) IS
  'Admin-only: Hockia AI answer ratings for the last p_days (totals, reasons, answer kinds, roles, daily series) plus a page of rows. Raises Unauthorized for non-admins.';

REVOKE ALL ON FUNCTION public.admin_get_hockia_ai_feedback(INT, TEXT, INT, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_hockia_ai_feedback(INT, TEXT, INT, INT, BOOLEAN) TO authenticated, service_role;

COMMIT;
