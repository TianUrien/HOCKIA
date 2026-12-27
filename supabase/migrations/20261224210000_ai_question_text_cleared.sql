-- Hockia AI: the stored text of a question does not outlive the conversation
--
-- nl-search logs every question to discovery_events for the admin's quality
-- reports: the question itself, the words left after the filters, the model's
-- written summary, the router's matched words and any provider error text.
-- Nothing cleared that text. Deleting the chat did not touch it, and deleting
-- the account only emptied user_id. The Privacy Policy says conversations
-- with Hockia AI are kept for up to 90 days unless the member deletes them
-- earlier (founder approved the clean-up on 2026-12-24).
--
-- From here the TEXT is cleared and the ROW stays, so every count in the
-- admin reports keeps its value:
--   1. daily, once a row is 89 days old (one run a day never passes 90), and
--      at any age when the row has no member; the same run clears what
--      members typed in Search (events search and search_result_click);
--   2. when the account is deleted, before user_id is emptied, together with
--      the typed text of that member's search events;
--   3. when a chat is deleted (one, "delete all", or the daily pruning).
-- hockia_ai_feedback follows the same rule for question, answer and comment;
-- rating and reason stay.
--
-- What "cleared" means, so the reports still count the same:
--   query_text            -> ''            (the column is NOT NULL)
--   parsed_filters.text_query -> '(cleared)' when it was set (the filter
--                            frequency report counts non-empty values)
--   parsed_filters.summary, _meta.signals, _meta.router_signals,
--   _meta.applied_role_summary -> removed
--   error_message         -> '(cleared)' when it was set (error counts test
--                            IS NOT NULL)
--   text_cleared_at       -> when
--
-- A deleted chat has no id in discovery_events. Its rows are matched by the
-- member and the chat's own time span on the server (first save to last
-- save, ten minutes either side). That can also clear the text of another
-- chat of the same member used inside that span: it only removes a copy
-- sooner, never keeps one longer.

SET search_path = public;

ALTER TABLE public.discovery_events
  ADD COLUMN IF NOT EXISTS text_cleared_at timestamptz;

COMMENT ON COLUMN public.discovery_events.text_cleared_at IS
  'When the free text of this row was cleared (query_text, text_query, summary, router words, error text). NULL: still holds text.';

-- ── The filters without the member's words ────────────────────────────────
CREATE OR REPLACE FUNCTION public.discovery_filters_without_text(p_filters jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_filters IS NULL OR jsonb_typeof(p_filters) <> 'object' THEN p_filters
    ELSE
      CASE WHEN COALESCE(p_filters->>'text_query', '') <> ''
           THEN jsonb_set(p_filters - 'summary', '{text_query}', '"(cleared)"'::jsonb)
           ELSE p_filters - 'summary'
      END
      || CASE WHEN jsonb_typeof(p_filters->'_meta') = 'object'
              THEN jsonb_build_object('_meta', (p_filters->'_meta') - 'signals' - 'router_signals' - 'applied_role_summary')
              ELSE '{}'::jsonb
         END
  END;
$$;

REVOKE ALL ON FUNCTION public.discovery_filters_without_text(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discovery_filters_without_text(jsonb) TO service_role;

-- ── 1. Daily ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.clear_expired_ai_question_text()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cutoff   timestamptz := timezone('utc', now()) - interval '89 days';
  v_events   integer;
  v_feedback integer;
  v_searches integer;
BEGIN
  -- Cron (no JWT) or an admin. Nobody else.
  IF NOT (public.is_platform_admin() OR COALESCE(current_setting('request.jwt.claims', true), '') = '') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  UPDATE discovery_events
     SET query_text      = '',
         parsed_filters  = public.discovery_filters_without_text(parsed_filters),
         error_message   = CASE WHEN error_message IS NULL THEN NULL ELSE '(cleared)' END,
         text_cleared_at = timezone('utc', now())
   WHERE text_cleared_at IS NULL
     AND (created_at <= v_cutoff OR user_id IS NULL);
  GET DIAGNOSTICS v_events = ROW_COUNT;

  UPDATE hockia_ai_feedback
     SET question = NULL, answer = NULL, comment = NULL
   WHERE created_at <= v_cutoff
     AND (question IS NOT NULL OR answer IS NOT NULL OR comment IS NOT NULL);
  GET DIAGNOSTICS v_feedback = ROW_COUNT;

  -- What members typed in Search: the text goes at 89 days (the events
  -- themselves are deleted at 90 by prune_old_logs), and at any age when no
  -- member is left behind it. The event and its numbers stay.
  UPDATE events
     SET properties = properties - 'search_term' - 'query'
   WHERE event_name IN ('search', 'search_result_click')
     AND (user_id IS NULL OR created_at <= v_cutoff)
     AND (properties ? 'search_term' OR properties ? 'query');
  GET DIAGNOSTICS v_searches = ROW_COUNT;

  RETURN jsonb_build_object('questions', v_events, 'feedback', v_feedback, 'searches', v_searches);
END;
$$;

REVOKE ALL ON FUNCTION public.clear_expired_ai_question_text() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_expired_ai_question_text() TO authenticated, service_role;

COMMENT ON FUNCTION public.clear_expired_ai_question_text() IS
  'Clears the stored text of Hockia AI questions once 89 days old, or at any age when the row has no member; the same for feedback text and for the text typed in Search. Rows and counts stay. Cron or admin only.';

-- ── 2. Account deleted ────────────────────────────────────────────────────
-- BEFORE DELETE, so it runs while user_id still names the member (the foreign
-- keys empty it afterwards). Feedback rows go with the account (CASCADE).
CREATE OR REPLACE FUNCTION public.clear_member_text_on_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE discovery_events
     SET query_text      = '',
         parsed_filters  = public.discovery_filters_without_text(parsed_filters),
         error_message   = CASE WHEN error_message IS NULL THEN NULL ELSE '(cleared)' END,
         text_cleared_at = timezone('utc', now())
   WHERE user_id = OLD.id
     AND text_cleared_at IS NULL;

  UPDATE events
     SET properties = properties - 'search_term' - 'query'
   WHERE user_id = OLD.id
     AND event_name IN ('search', 'search_result_click')
     AND (properties ? 'search_term' OR properties ? 'query');

  UPDATE events
     SET properties = properties - 'search_term' - 'query'
   WHERE resolved_user_id = OLD.id
     AND event_name IN ('search', 'search_result_click')
     AND (properties ? 'search_term' OR properties ? 'query');

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.clear_member_text_on_profile_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clear_member_text_on_profile_delete ON public.profiles;
CREATE TRIGGER trg_clear_member_text_on_profile_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_member_text_on_profile_delete();

-- ── 3. Chat deleted ───────────────────────────────────────────────────────
-- In the database, because installed apps delete the chat row directly.
CREATE OR REPLACE FUNCTION public.clear_question_text_on_chat_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE discovery_events
     SET query_text      = '',
         parsed_filters  = public.discovery_filters_without_text(parsed_filters),
         error_message   = CASE WHEN error_message IS NULL THEN NULL ELSE '(cleared)' END,
         text_cleared_at = timezone('utc', now())
   WHERE user_id = OLD.user_id
     AND text_cleared_at IS NULL
     AND created_at >= OLD.created_at - interval '10 minutes'
     AND created_at <= OLD.updated_at + interval '10 minutes';

  -- Ratings of this chat's answers keep rating and reason, lose the text.
  IF jsonb_typeof(OLD.messages) = 'array' THEN
    UPDATE hockia_ai_feedback f
       SET question = NULL, answer = NULL, comment = NULL
     WHERE f.user_id = OLD.user_id
       AND (f.question IS NOT NULL OR f.answer IS NOT NULL OR f.comment IS NOT NULL)
       AND f.message_id IN (
         SELECT left(m->>'id', 80)
           FROM jsonb_array_elements(OLD.messages) m
          WHERE m->>'id' IS NOT NULL
       );
  END IF;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.clear_question_text_on_chat_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clear_question_text_on_chat_delete ON public.hockia_ai_chats;
CREATE TRIGGER trg_clear_question_text_on_chat_delete
  AFTER DELETE ON public.hockia_ai_chats
  FOR EACH ROW EXECUTE FUNCTION public.clear_question_text_on_chat_delete();

-- ── Admin lists: cleared rows leave the two text lists, stay in the counts ─
-- The function below is the one from 20260615140000 with one line added to
-- each list ("AND de.query_text <> ''"). It replaces that exact version only.
DO $guard$
DECLARE v_md5 text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'admin_get_discovery_analytics';
  IF v_md5 IS DISTINCT FROM '8de19c67074616e9b8155858bd301626' THEN
    RAISE EXCEPTION 'admin_get_discovery_analytics is not the version this migration was written against (%); re-derive the change', v_md5;
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public.admin_get_discovery_analytics(
  p_days INT DEFAULT 30,
  p_exclude_test BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since TIMESTAMPTZ := now() - (p_days || ' days')::INTERVAL;
  v_summary JSONB;
  v_failure_breakdown JSONB;
  v_intent_breakdown JSONB;
  v_filter_frequency JSONB;
  v_daily_trend JSONB;
  v_top_users JSONB;
  v_zero_result_queries JSONB;
  v_recent_queries JSONB;
BEGIN
  -- Admin-only check
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  -- ── Summary stats ─────────────────────────────────────────────────────
  SELECT jsonb_build_object(
    'total_queries', COALESCE(COUNT(*), 0),
    'unique_users', COALESCE(COUNT(DISTINCT de.user_id), 0),
    'avg_result_count', COALESCE(
      ROUND(AVG(de.result_count) FILTER (WHERE de.intent = 'search'), 1), 0
    ),
    -- Legacy field kept for backward compat (result_count=0 AND intent='search').
    'zero_result_queries', COALESCE(
      COUNT(*) FILTER (WHERE de.result_count = 0 AND de.intent = 'search'), 0
    ),
    -- Every 0-card query, regardless of intent (the failure_breakdown denominator).
    'zero_result_total', COALESCE(
      COUNT(*) FILTER (WHERE de.result_count = 0), 0
    ),
    -- The HONEST number: searches that genuinely matched nothing.
    'true_zero_result_queries', COALESCE(
      COUNT(*) FILTER (
        WHERE de.result_count = 0
          AND public.discovery_zero_result_category(de.intent, de.parsed_filters, de.error_message) = 'real_no_result'
      ), 0
    ),
    'avg_response_time_ms', COALESCE(ROUND(AVG(de.response_time_ms)), 0),
    'error_count', COALESCE(
      COUNT(*) FILTER (WHERE de.error_message IS NOT NULL), 0
    )
  )
  INTO v_summary
  FROM discovery_events de
  LEFT JOIN profiles p ON p.id = de.user_id
  WHERE de.created_at >= v_since
    AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false);

  -- ── Failure breakdown: every 0-card query bucketed (mutually exclusive) ─
  SELECT COALESCE(
    jsonb_object_agg(bucket, jsonb_build_object('count', cnt, 'percentage', pct)),
    '{}'::jsonb
  )
  INTO v_failure_breakdown
  FROM (
    SELECT
      bucket,
      COUNT(*) AS cnt,
      ROUND(COUNT(*)::numeric / NULLIF(SUM(COUNT(*)) OVER(), 0) * 100, 1) AS pct
    FROM (
      SELECT public.discovery_zero_result_category(de.intent, de.parsed_filters, de.error_message) AS bucket
      FROM discovery_events de
      LEFT JOIN profiles p ON p.id = de.user_id
      WHERE de.result_count = 0
        AND de.created_at >= v_since
        AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false)
    ) classified
    GROUP BY bucket
  ) agg;

  -- ── Intent breakdown ──────────────────────────────────────────────────
  SELECT COALESCE(jsonb_agg(row_to_json(sub)::jsonb ORDER BY sub.count DESC), '[]'::jsonb)
  INTO v_intent_breakdown
  FROM (
    SELECT
      de.intent,
      COUNT(*) AS count,
      ROUND(COUNT(*)::numeric / NULLIF(SUM(COUNT(*)) OVER(), 0) * 100, 1) AS percentage
    FROM discovery_events de
    LEFT JOIN profiles p ON p.id = de.user_id
    WHERE de.created_at >= v_since
      AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false)
    GROUP BY de.intent
  ) sub;

  -- ── Filter frequency ──────────────────────────────────────────────────
  SELECT COALESCE(jsonb_agg(row_to_json(sub)::jsonb ORDER BY sub.count DESC), '[]'::jsonb)
  INTO v_filter_frequency
  FROM (
    SELECT filter_name, COUNT(*) AS count
    FROM (
      SELECT unnest(ARRAY[
        CASE WHEN de.parsed_filters->'roles' IS NOT NULL
             AND jsonb_array_length(de.parsed_filters->'roles') > 0
             THEN 'roles' END,
        CASE WHEN de.parsed_filters->'positions' IS NOT NULL
             AND jsonb_array_length(de.parsed_filters->'positions') > 0
             THEN 'positions' END,
        CASE WHEN de.parsed_filters->>'gender' IS NOT NULL
             AND de.parsed_filters->>'gender' != ''
             THEN 'gender' END,
        CASE WHEN (de.parsed_filters->>'min_age')::int IS NOT NULL
             OR (de.parsed_filters->>'max_age')::int IS NOT NULL
             THEN 'age' END,
        CASE WHEN de.parsed_filters->'nationalities' IS NOT NULL
             AND jsonb_array_length(de.parsed_filters->'nationalities') > 0
             THEN 'nationalities' END,
        CASE WHEN de.parsed_filters->'locations' IS NOT NULL
             AND jsonb_array_length(de.parsed_filters->'locations') > 0
             THEN 'locations' END,
        CASE WHEN de.parsed_filters->'leagues' IS NOT NULL
             AND jsonb_array_length(de.parsed_filters->'leagues') > 0
             THEN 'leagues' END,
        CASE WHEN de.parsed_filters->'countries' IS NOT NULL
             AND jsonb_array_length(de.parsed_filters->'countries') > 0
             THEN 'countries' END,
        CASE WHEN (de.parsed_filters->>'eu_passport')::boolean = true
             THEN 'eu_passport' END,
        CASE WHEN de.parsed_filters->>'availability' IS NOT NULL
             AND de.parsed_filters->>'availability' != ''
             THEN 'availability' END,
        CASE WHEN (de.parsed_filters->>'min_references')::int > 0
             THEN 'references' END,
        CASE WHEN (de.parsed_filters->>'min_career_entries')::int > 0
             THEN 'career_entries' END,
        CASE WHEN de.parsed_filters->>'text_query' IS NOT NULL
             AND de.parsed_filters->>'text_query' != ''
             THEN 'text_query' END
      ]) AS filter_name
      FROM discovery_events de
      LEFT JOIN profiles p ON p.id = de.user_id
      WHERE de.intent = 'search'
        AND de.parsed_filters IS NOT NULL
        AND de.created_at >= v_since
        AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false)
    ) expanded
    WHERE filter_name IS NOT NULL
    GROUP BY filter_name
  ) sub;

  -- ── Daily trend ───────────────────────────────────────────────────────
  SELECT COALESCE(jsonb_agg(row_to_json(sub)::jsonb ORDER BY sub.date), '[]'::jsonb)
  INTO v_daily_trend
  FROM (
    SELECT
      de.created_at::date AS date,
      COUNT(*) AS queries,
      COUNT(DISTINCT de.user_id) AS unique_users
    FROM discovery_events de
    LEFT JOIN profiles p ON p.id = de.user_id
    WHERE de.created_at >= v_since
      AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false)
    GROUP BY de.created_at::date
    ORDER BY de.created_at::date
  ) sub;

  -- ── Top users (max 50) ────────────────────────────────────────────────
  SELECT COALESCE(jsonb_agg(row_to_json(sub)::jsonb ORDER BY sub.query_count DESC), '[]'::jsonb)
  INTO v_top_users
  FROM (
    SELECT
      de.user_id,
      p.full_name AS display_name,
      p.email,
      p.role,
      p.avatar_url,
      COUNT(*) AS query_count,
      MAX(de.created_at) AS last_query_at
    FROM discovery_events de
    JOIN profiles p ON p.id = de.user_id
    WHERE de.created_at >= v_since
      AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false)
    GROUP BY de.user_id, p.full_name, p.email, p.role, p.avatar_url
    ORDER BY COUNT(*) DESC
    LIMIT 50
  ) sub;

  -- ── Zero-result queries list: REAL failed searches only (most recent 50) ─
  SELECT COALESCE(jsonb_agg(row_to_json(sub)::jsonb ORDER BY sub.created_at DESC), '[]'::jsonb)
  INTO v_zero_result_queries
  FROM (
    SELECT
      de.id,
      de.user_id,
      p.full_name AS display_name,
      de.query_text,
      de.intent,
      de.parsed_filters,
      (de.parsed_filters->'_meta'->>'kind') AS meta_kind,
      de.created_at
    FROM discovery_events de
    LEFT JOIN profiles p ON p.id = de.user_id
    WHERE de.result_count = 0
      AND de.query_text <> ''
      AND public.discovery_zero_result_category(de.intent, de.parsed_filters, de.error_message) = 'real_no_result'
      AND de.created_at >= v_since
      AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false)
    ORDER BY de.created_at DESC
    LIMIT 50
  ) sub;

  -- ── Recent queries (most recent 100) ──────────────────────────────────
  SELECT COALESCE(jsonb_agg(row_to_json(sub)::jsonb ORDER BY sub.created_at DESC), '[]'::jsonb)
  INTO v_recent_queries
  FROM (
    SELECT
      de.id,
      de.user_id,
      p.full_name AS display_name,
      de.role,
      de.query_text,
      de.intent,
      de.result_count,
      de.parsed_filters,
      de.response_time_ms,
      de.created_at
    FROM discovery_events de
    LEFT JOIN profiles p ON p.id = de.user_id
    WHERE de.created_at >= v_since
      AND de.query_text <> ''
      AND (NOT p_exclude_test OR COALESCE(p.is_test_account, false) = false)
    ORDER BY de.created_at DESC
    LIMIT 100
  ) sub;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'failure_breakdown', v_failure_breakdown,
    'intent_breakdown', v_intent_breakdown,
    'filter_frequency', v_filter_frequency,
    'daily_trend', v_daily_trend,
    'top_users', v_top_users,
    'zero_result_queries', v_zero_result_queries,
    'recent_queries', v_recent_queries,
    'period_days', p_days,
    'generated_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_discovery_analytics(integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_discovery_analytics(integer, boolean) TO authenticated, service_role;

-- ── Schedule: daily at 03:41 UTC ──────────────────────────────────────────
DO $$
BEGIN
  PERFORM cron.schedule('clear_expired_ai_question_text_daily', '41 3 * * *',
    $cron$SELECT public.clear_expired_ai_question_text();$cron$);
EXCEPTION
  WHEN undefined_function OR invalid_schema_name THEN
    RAISE NOTICE 'pg_cron not available; schedule clear_expired_ai_question_text() by hand';
END $$;
