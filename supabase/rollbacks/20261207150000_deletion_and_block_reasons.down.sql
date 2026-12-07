-- Rollback for 20261207150000_deletion_and_block_reasons.sql. Drops the new
-- functions, restores admin_get_member_blockers as left by 20261123200000 and
-- removes the reason columns. The deletion feedback already collected is
-- dropped with its table: export it first if it is wanted.

BEGIN;

DROP FUNCTION IF EXISTS public.admin_get_account_deletions(INT, INT, INT, BOOLEAN);
DROP FUNCTION IF EXISTS public.set_block_reason(UUID, TEXT, TEXT);
DROP TABLE IF EXISTS public.account_deletion_feedback;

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
             coalesce(p.is_blocked, false) AS is_blocked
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

ALTER TABLE public.user_blocks
  DROP COLUMN IF EXISTS reason,
  DROP COLUMN IF EXISTS reason_note;

COMMIT;
