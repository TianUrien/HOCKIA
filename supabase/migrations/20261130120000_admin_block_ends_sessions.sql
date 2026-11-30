-- =============================================================================
-- An admin block now closes the member's access, not only their visibility
-- =============================================================================
-- Until now admin_block_user only set profiles.is_blocked. That hides the
-- member from everyone else, but their own sessions kept working and they
-- could sign in again: a blocked account could still message, apply and post.
--
-- Now, in the same transaction as the block:
--   1. auth.users.banned_until is set far in the future. Supabase Auth then
--      refuses every new sign-in and every token refresh with "User is
--      banned", which the app already turns into "this account isn't
--      available" (lib/oauthErrorMessage.ts). This is the same ban the age
--      gate applies to frozen under-18 accounts.
--   2. Every session of the member is deleted (refresh tokens cascade), so no
--      device can renew its access. An access token already issued stays
--      valid until it expires (at most one hour).
--
-- admin_unblock_user lifts the ban again, unless the account is also a frozen
-- under-18 account: that ban belongs to the age gate and is lifted only by it.
--
-- A fixed date, not 'infinity': Supabase Auth reads banned_until into a Go
-- time value, which has no infinity.
--
-- Backfill: members blocked before this migration get the same treatment.
--
-- Probe:    supabase/tests/security/admin_block_ends_sessions.probe.sql
-- Rollback: supabase/rollbacks/20261130120000_admin_block_ends_sessions.down.sql
-- =============================================================================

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
  v_sessions_ended INTEGER := 0;
BEGIN
  -- Verify caller is admin
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  v_admin_id := auth.uid();

  IF p_profile_id = v_admin_id THEN
    RAISE EXCEPTION 'Admins cannot block their own account';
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
    is_blocked = true,
    blocked_at = now(),
    blocked_reason = p_reason,
    blocked_by = v_admin_id,
    updated_at = now()
  WHERE id = p_profile_id;

  -- Close access: no new sign-in, no token refresh, no open session.
  UPDATE auth.users
  SET banned_until = greatest(coalesce(banned_until, now()), now() + interval '100 years')
  WHERE id = p_profile_id;

  DELETE FROM auth.sessions WHERE user_id = p_profile_id;
  GET DIAGNOSTICS v_sessions_ended = ROW_COUNT;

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
    jsonb_build_object('reason', p_reason, 'sessions_ended', v_sessions_ended)
  );

  RETURN json_build_object(
    'success', true,
    'profile_id', p_profile_id,
    'blocked_at', now(),
    'sessions_ended', v_sessions_ended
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
  v_frozen_minor BOOLEAN;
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
  ), p.frozen_minor_at IS NOT NULL
  INTO v_old_data, v_frozen_minor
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

  -- Lift the access ban, unless the age gate holds its own ban on the account.
  IF NOT coalesce(v_frozen_minor, false) THEN
    UPDATE auth.users SET banned_until = NULL WHERE id = p_profile_id;
  END IF;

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
    jsonb_build_object('access_restored', NOT coalesce(v_frozen_minor, false))
  );

  RETURN json_build_object(
    'success', true,
    'profile_id', p_profile_id
  );
END;
$function$;

-- Backfill: members already blocked lose their sessions and the ability to
-- sign in again, exactly as a block made from now on.
UPDATE auth.users u
SET banned_until = greatest(coalesce(u.banned_until, now()), now() + interval '100 years')
FROM public.profiles p
WHERE p.id = u.id AND p.is_blocked;

DELETE FROM auth.sessions s
USING public.profiles p
WHERE p.id = s.user_id AND p.is_blocked;
