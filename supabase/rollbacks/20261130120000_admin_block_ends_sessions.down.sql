-- Rollback for 20261130120000_admin_block_ends_sessions.sql: restores
-- admin_block_user and admin_unblock_user as they were before (from
-- 202512091301_admin_rpc_functions.sql and 20261006100000_audit_db_hardening.sql),
-- verbatim.
--
-- It does NOT lift the Supabase Auth bans the migration applied: reopening a
-- blocked member's access must be a deliberate admin act. To restore one
-- account after this rollback, set auth.users.banned_until = NULL for it.

CREATE OR REPLACE FUNCTION public.admin_block_user(p_profile_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_old_data JSONB;
  v_new_data JSONB;
  v_admin_id UUID;
BEGIN
  -- Verify caller is admin
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  v_admin_id := auth.uid();

  -- Get current state
  SELECT jsonb_build_object(
    'is_blocked', p.is_blocked,
    'blocked_at', p.blocked_at,
    'blocked_reason', p.blocked_reason,
    'blocked_by', p.blocked_by
  )
  INTO v_old_data
  FROM profiles p
  WHERE p.id = p_profile_id;

  IF v_old_data IS NULL THEN
    RAISE EXCEPTION 'Profile not found: %', p_profile_id;
  END IF;

  -- Update profile
  UPDATE profiles
  SET 
    is_blocked = true,
    blocked_at = now(),
    blocked_reason = p_reason,
    blocked_by = v_admin_id,
    updated_at = now()
  WHERE id = p_profile_id;

  -- Get new state
  SELECT jsonb_build_object(
    'is_blocked', p.is_blocked,
    'blocked_at', p.blocked_at,
    'blocked_reason', p.blocked_reason,
    'blocked_by', p.blocked_by
  )
  INTO v_new_data
  FROM profiles p
  WHERE p.id = p_profile_id;

  -- Log the action
  PERFORM public.admin_log_action(
    'block_user',
    'profile',
    p_profile_id,
    v_old_data,
    v_new_data,
    jsonb_build_object('reason', p_reason)
  );

  RETURN json_build_object(
    'success', true,
    'profile_id', p_profile_id,
    'blocked_at', now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_unblock_user(p_profile_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_old_data JSONB;
  v_new_data JSONB;
BEGIN
  -- Verify caller is admin
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  -- Get current state
  SELECT jsonb_build_object(
    'is_blocked', p.is_blocked,
    'blocked_at', p.blocked_at,
    'blocked_reason', p.blocked_reason,
    'blocked_by', p.blocked_by
  )
  INTO v_old_data
  FROM profiles p
  WHERE p.id = p_profile_id;

  IF v_old_data IS NULL THEN
    RAISE EXCEPTION 'Profile not found: %', p_profile_id;
  END IF;

  -- Update profile
  UPDATE profiles
  SET 
    is_blocked = false,
    blocked_at = NULL,
    blocked_reason = NULL,
    blocked_by = NULL,
    updated_at = now()
  WHERE id = p_profile_id;

  -- An unblocked account is no longer "removed": clear the marker so the chat
  -- stops showing the removed-account notice (audit 2026-10-06).
  DELETE FROM removed_account_notices WHERE profile_id = p_profile_id;

  -- Get new state
  v_new_data := jsonb_build_object(
    'is_blocked', false,
    'blocked_at', NULL,
    'blocked_reason', NULL,
    'blocked_by', NULL
  );

  -- Log the action
  PERFORM public.admin_log_action(
    'unblock_user',
    'profile',
    p_profile_id,
    v_old_data,
    v_new_data,
    '{}'::JSONB
  );

  RETURN json_build_object(
    'success', true,
    'profile_id', p_profile_id
  );
END;
$function$;
