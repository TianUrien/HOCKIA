-- Why members leave and why they block.
--
-- Founder 2026-12-07, after a member deleted their account and nothing said
-- why: ask, optionally, at both moments, and show the answers in the admin
-- portal.
--
-- 1. account_deletion_feedback: one row per deleted account, written by the
--    delete-account edge function (service role) only after the account is
--    really gone. `reason` is one of a fixed list or NULL when the member
--    skipped the question; `comment` is their optional free text. The row is
--    anonymous on purpose (founder ruling): role, country, account age and
--    date, no id, name or email, because the member asked for their data to be
--    deleted. No client can read or write the table; admins read it through
--    admin_get_account_deletions.
--
-- 2. user_blocks.reason / reason_note: the block itself is unchanged (one
--    tap, block_user). Afterwards the app may ask why, and the answer is
--    stored on the member's own block row through set_block_reason. The
--    blocked person never sees it. It leaves with the row (unblock, or either
--    account deleted).
--
-- 3. admin_get_member_blockers also returns the reason and note. Same gate
--    and same audit-log line as before.
--
-- Grants: every function REVOKEd from PUBLIC and anon. set_block_reason and
-- the admin reads are EXECUTE for authenticated (the admin reads refuse
-- non-admins) and service_role.
-- Rollback: supabase/rollbacks/20261207150000_deletion_and_block_reasons.down.sql
-- Probe:    supabase/tests/security/deletion_and_block_reasons.probe.sql

BEGIN;

-- ── 1. account_deletion_feedback ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.account_deletion_feedback (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reason           TEXT NULL CHECK (reason IN (
                     'not_found', 'not_enough_activity', 'too_many_notifications',
                     'bad_experience', 'privacy', 'mistake_or_duplicate', 'other')),
  comment          TEXT NULL CHECK (char_length(comment) <= 500),
  role             TEXT NULL CHECK (char_length(role) <= 20),
  country          TEXT NULL CHECK (char_length(country) <= 80),
  account_age_days INT  NULL CHECK (account_age_days >= 0),
  is_test_account  BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

COMMENT ON TABLE public.account_deletion_feedback IS
  'One anonymous row per deleted account: optional reason and comment, plus role, country and account age. Written by the delete-account edge function; read by admins via admin_get_account_deletions.';

CREATE INDEX IF NOT EXISTS account_deletion_feedback_created_idx
  ON public.account_deletion_feedback (created_at DESC);

ALTER TABLE public.account_deletion_feedback ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.account_deletion_feedback FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.account_deletion_feedback TO service_role;

CREATE OR REPLACE FUNCTION public.admin_get_account_deletions(
  p_days INT DEFAULT 90,
  p_limit INT DEFAULT 50,
  p_offset INT DEFAULT 0,
  p_exclude_test BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_since TIMESTAMPTZ;
  v_summary JSONB;
  v_by_reason JSONB;
  v_by_role JSONB;
  v_rows JSONB;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_days IS NULL OR p_days < 1 THEN p_days := 90; END IF;
  IF p_days > 730 THEN p_days := 730; END IF;
  IF p_limit IS NULL OR p_limit < 1 THEN p_limit := 1; END IF;
  IF p_limit > 200 THEN p_limit := 200; END IF;
  IF p_offset IS NULL OR p_offset < 0 THEN p_offset := 0; END IF;

  v_since := now() - make_interval(days => p_days);

  SELECT jsonb_build_object(
    'total', COUNT(*)::INT,
    'with_reason', COUNT(*) FILTER (WHERE reason IS NOT NULL)::INT,
    'with_comment', COUNT(*) FILTER (WHERE comment IS NOT NULL)::INT,
    'median_account_age_days', (percentile_cont(0.5) WITHIN GROUP (ORDER BY account_age_days))::INT
  ) INTO v_summary
  FROM public.account_deletion_feedback f
  WHERE f.created_at >= v_since AND (NOT p_exclude_test OR NOT f.is_test_account);

  SELECT COALESCE(jsonb_agg(jsonb_build_object('reason', reason, 'count', n) ORDER BY n DESC, reason), '[]'::jsonb)
  INTO v_by_reason
  FROM (
    SELECT COALESCE(f.reason, 'none') AS reason, COUNT(*)::INT AS n
    FROM public.account_deletion_feedback f
    WHERE f.created_at >= v_since AND (NOT p_exclude_test OR NOT f.is_test_account)
    GROUP BY 1
  ) s;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('role', role, 'count', n) ORDER BY n DESC, role), '[]'::jsonb)
  INTO v_by_role
  FROM (
    SELECT COALESCE(f.role, 'unknown') AS role, COUNT(*)::INT AS n
    FROM public.account_deletion_feedback f
    WHERE f.created_at >= v_since AND (NOT p_exclude_test OR NOT f.is_test_account)
    GROUP BY 1
  ) s;

  SELECT COALESCE(jsonb_agg(to_jsonb(sub) ORDER BY sub.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT f.id, f.reason, f.comment, f.role, f.country, f.account_age_days,
           f.is_test_account, f.created_at
    FROM public.account_deletion_feedback f
    WHERE f.created_at >= v_since AND (NOT p_exclude_test OR NOT f.is_test_account)
    ORDER BY f.created_at DESC
    LIMIT p_limit OFFSET p_offset
  ) sub;

  RETURN jsonb_build_object(
    'days', p_days,
    'summary', v_summary,
    'by_reason', v_by_reason,
    'by_role', v_by_role,
    'rows', v_rows,
    'limit', p_limit,
    'offset', p_offset
  );
END;
$$;

COMMENT ON FUNCTION public.admin_get_account_deletions(INT, INT, INT, BOOLEAN) IS
  'Admin-only: deleted accounts in the last p_days with the reason each member gave (totals, by reason, by role, a page of anonymous rows). Raises Unauthorized for non-admins.';

REVOKE ALL ON FUNCTION public.admin_get_account_deletions(INT, INT, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_account_deletions(INT, INT, INT, BOOLEAN) TO authenticated, service_role;

-- ── 2. Reason on a member's own block ────────────────────────────────
ALTER TABLE public.user_blocks
  ADD COLUMN IF NOT EXISTS reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS reason_note TEXT NULL;

ALTER TABLE public.user_blocks DROP CONSTRAINT IF EXISTS user_blocks_reason_check;
ALTER TABLE public.user_blocks ADD CONSTRAINT user_blocks_reason_check
  CHECK (reason IN ('spam', 'harassment', 'inappropriate', 'fake_profile', 'no_contact', 'other'));

ALTER TABLE public.user_blocks DROP CONSTRAINT IF EXISTS user_blocks_reason_note_check;
ALTER TABLE public.user_blocks ADD CONSTRAINT user_blocks_reason_note_check
  CHECK (char_length(reason_note) <= 300);

CREATE OR REPLACE FUNCTION public.set_block_reason(
  p_blocked_id UUID,
  p_reason TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_note TEXT := NULLIF(btrim(left(COALESCE(p_note, ''), 300)), '');
  v_found BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('spam', 'harassment', 'inappropriate', 'fake_profile', 'no_contact', 'other') THEN
    RAISE EXCEPTION 'Unknown reason';
  END IF;

  UPDATE public.user_blocks
     SET reason = p_reason, reason_note = v_note
   WHERE blocker_id = auth.uid() AND blocked_id = p_blocked_id;
  v_found := FOUND;
  RETURN v_found;
END;
$$;

COMMENT ON FUNCTION public.set_block_reason(UUID, TEXT, TEXT) IS
  'A member records why they blocked someone, on their own existing block row. Returns false when there is no such block.';

REVOKE ALL ON FUNCTION public.set_block_reason(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_block_reason(UUID, TEXT, TEXT) TO authenticated, service_role;

-- ── 3. Admin: who blocked a member, now with the reason ──────────────
CREATE OR REPLACE FUNCTION public.admin_get_member_blockers(p_profile_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_profile_id IS NULL THEN
    RAISE EXCEPTION 'profile id required';
  END IF;

  SELECT jsonb_agg(to_jsonb(sub) ORDER BY sub.blocked_at DESC, sub.profile_id) INTO v_rows
    FROM (
      SELECT b.blocker_id AS profile_id,
             p.full_name, p.role, p.avatar_url,
             b.created_at AS blocked_at,
             coalesce(p.is_blocked, false) AS is_blocked,
             b.reason, b.reason_note
        FROM public.user_blocks b
        LEFT JOIN public.profiles p ON p.id = b.blocker_id
       WHERE b.blocked_id = p_profile_id
       ORDER BY b.created_at DESC, b.blocker_id
       LIMIT 200
    ) sub;

  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'view_member_blockers', 'profile', p_profile_id,
          jsonb_build_object('blockers_returned', coalesce(jsonb_array_length(v_rows), 0)));

  RETURN jsonb_build_object('rows', coalesce(v_rows, '[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_member_blockers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_member_blockers(uuid) TO authenticated, service_role;

COMMIT;
