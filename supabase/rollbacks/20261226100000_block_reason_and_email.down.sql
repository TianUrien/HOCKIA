-- Rollback of 20261226100000_block_reason_and_email.sql
-- The block's text goes back to the profile row, then the table goes. Texts of
-- lifted blocks and of deleted accounts are lost with it.

DO $cron$
BEGIN
  PERFORM cron.unschedule('purge_expired_block_records_daily');
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'no purge_expired_block_records_daily schedule';
END
$cron$;

UPDATE public.profiles p
   SET blocked_reason = coalesce(n.internal_note, n.member_text, n.reason_key)
  FROM public.account_block_notices n
 WHERE n.profile_id = p.id AND n.lifted_at IS NULL AND p.is_blocked;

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
  v_preview jsonb;
  v_content jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;
  v_place := admin_report_place(r.content_type, r.reason);

  SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role,
                            'blocked', coalesce(p.is_blocked, false), 'frozen', p.frozen_minor_at IS NOT NULL)
    INTO v_target FROM profiles p WHERE p.id = r.target_id;

  -- Content an admin can hide from here: an excerpt of its text and where it
  -- sits, never the photo or the video itself. Gone or already hidden: no
  -- takedown. An opportunity is taken down from its own admin page, where
  -- telling the publisher is chosen case by case.
  IF v_place = 'post' AND r.content_id IS NOT NULL
     AND r.content_type IN ('post', 'comment', 'profile_comment', 'feed_item', 'feed_item_comment', 'video') THEN
    v_preview := public.admin_content_preview(r.content_type, r.content_id);
    IF coalesce((v_preview->>'found')::boolean, false) THEN
      v_content := jsonb_build_object(
        'found', true,
        'excerpt', v_preview->>'excerpt',
        'post_id', v_preview->'post_id',
        'profile_id', v_preview->'context_profile_id',
        'profile_role', v_preview->'context_profile_role',
        'hidden', (v_preview->>'takedown_id') IS NOT NULL);
      v_takedown := (v_preview->>'takedown_id') IS NULL;
    ELSE
      v_content := jsonb_build_object('found', false);
    END IF;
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
    'content', v_content,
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

DROP TRIGGER IF EXISTS trg_keep_block_record_on_profile_delete ON public.profiles;
DROP FUNCTION IF EXISTS public.keep_block_record_on_profile_delete();
DROP FUNCTION IF EXISTS public.purge_expired_block_records();
DROP FUNCTION IF EXISTS public.record_block_email_bounce(uuid, text, boolean, timestamptz);
DROP FUNCTION IF EXISTS public.account_mail_refusal(text);
DROP FUNCTION IF EXISTS public.finish_block_email(uuid, text, boolean, text, timestamptz);
DROP FUNCTION IF EXISTS public.claim_block_email(uuid, text);
DROP FUNCTION IF EXISTS public.admin_set_block_email(uuid, text, integer, text);
DROP FUNCTION IF EXISTS public.admin_get_block_emails_waiting();
DROP FUNCTION IF EXISTS public.admin_get_block_state(uuid);
DROP FUNCTION IF EXISTS public.block_email_shown_error(text, timestamptz, text);
DROP FUNCTION IF EXISTS public.block_email_shown_state(text, timestamptz);
DROP FUNCTION IF EXISTS public.admin_block_account(uuid, text, integer, text, text, boolean, uuid);
DROP FUNCTION IF EXISTS public.block_reason_fits_section(text, integer);
DROP FUNCTION IF EXISTS public.apply_account_block(uuid, boolean);
ALTER TABLE public.banned_emails DROP COLUMN IF EXISTS account_deleted_at;
DROP TABLE IF EXISTS public.account_block_notices;
