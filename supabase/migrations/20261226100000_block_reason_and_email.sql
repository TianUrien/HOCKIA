-- =============================================================================
-- Blocking an account: a reason, an email to the person, and how long it is kept
-- =============================================================================
-- Founder with Legal and design, 2026-12-23 and 2026-12-24.
--
-- Until now a block kept one free text on the member's own profile row, copied
-- it into the audit log, and told the person nothing. From here:
--
--   * account_block_notices keeps one row per block: the reason, the Terms
--     section, what the person reads, an internal note, and what really
--     happened to the email. Server only, no client role reads the table.
--   * profiles.blocked_reason only says that a reason is recorded. That column
--     is readable through the API, so a reason or a note must not live there.
--   * the audit log keeps who blocked whom and when, never the reason.
--   * not telling the person is only possible because it would put someone at
--     risk. It needs an internal note and stays pending in Seguridad until the
--     email is sent.
--   * reason, note and text: kept while the block is in force, deleted 12
--     months after it is lifted or after the account is deleted.
--   * banned_emails: 12 months after the account is deleted the row keeps the
--     address and the date only, so the ban itself still works.
--
-- Compatibility: admin_block_user(uuid, text), admin_unblock_user(uuid) and
-- admin_act_on_report('block') keep their signatures for the admin pages that
-- are published today. A block made through them records its text as the
-- internal note and leaves the email pending.
-- No email is sent by this migration: accounts already blocked start as "none".
--
-- Rollback: supabase/rollbacks/20261226100000_block_reason_and_email.down.sql
-- Probe:    supabase/tests/security/block_reason_and_email.probe.sql
-- =============================================================================

CREATE TABLE public.account_block_notices (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id          uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- Survives the account, for a complaint made after it was deleted.
  former_profile_id   uuid NOT NULL,
  -- NULL: blocked before reasons existed, or from an older admin page.
  reason_key          text CHECK (reason_key IN (
                        'impersonation', 'spam', 'harassment', 'false_identity',
                        'fraud_danger', 'minor_risk', 'block_evasion', 'other')),
  terms_section       smallint CHECK (terms_section BETWEEN 1 AND 40),
  member_text         text,
  internal_note       text,
  language            text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'es')),
  email_state         text NOT NULL DEFAULT 'pending'
                        CHECK (email_state IN ('none', 'pending', 'sending', 'sent', 'failed')),
  email_error         text,
  email_error_at      timestamptz,
  email_attempted_at  timestamptz,
  email_sent_at       timestamptz,
  blocked_by          uuid,
  blocked_at          timestamptz NOT NULL DEFAULT now(),
  lifted_at           timestamptz,
  reopen_state        text NOT NULL DEFAULT 'none'
                        CHECK (reopen_state IN ('none', 'pending', 'sending', 'sent', 'failed')),
  reopen_error        text,
  reopen_error_at     timestamptz,
  reopen_attempted_at timestamptz,
  reopen_sent_at      timestamptz,
  account_deleted_at  timestamptz,
  purge_after         timestamptz
);
COMMENT ON TABLE public.account_block_notices IS
  'One row per admin block: reason, Terms section, text for the person, internal note and email state. Server only. Deleted 12 months after the block is lifted or the account is deleted.';

-- One block in force per account.
CREATE UNIQUE INDEX account_block_notices_active_uidx
  ON public.account_block_notices (profile_id) WHERE lifted_at IS NULL AND profile_id IS NOT NULL;
CREATE INDEX account_block_notices_profile_idx ON public.account_block_notices (profile_id);
CREATE INDEX account_block_notices_purge_idx ON public.account_block_notices (purge_after) WHERE purge_after IS NOT NULL;

ALTER TABLE public.account_block_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_block_notices FROM anon, authenticated;
GRANT ALL ON TABLE public.account_block_notices TO service_role;

ALTER TABLE public.banned_emails ADD COLUMN account_deleted_at timestamptz;
-- Accounts already deleted: the real date is not known, so the period starts now.
UPDATE public.banned_emails b SET account_deleted_at = now()
 WHERE b.source_profile_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = b.source_profile_id);

-- ---------------------------------------------------------------------------
-- The block itself. Internal: every way in ends here.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_account_block(p_profile_id uuid, p_has_reason boolean)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_sessions integer := 0;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;
  IF p_profile_id = auth.uid() THEN
    RAISE EXCEPTION 'Admins cannot block their own account';
  END IF;

  SELECT jsonb_build_object('is_blocked', p.is_blocked, 'blocked_at', p.blocked_at, 'blocked_by', p.blocked_by)
    INTO v_old FROM profiles p WHERE p.id = p_profile_id;
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'Profile not found: %', p_profile_id;
  END IF;

  UPDATE profiles
     SET is_blocked = true,
         blocked_at = now(),
         -- Never the reason: this column is readable through the API.
         blocked_reason = CASE WHEN p_has_reason THEN 'recorded' END,
         blocked_by = auth.uid(),
         updated_at = now()
   WHERE id = p_profile_id;

  -- Close access: no new sign-in, no token refresh, no open session.
  UPDATE auth.users
     SET banned_until = greatest(coalesce(banned_until, now()), now() + interval '100 years')
   WHERE id = p_profile_id;
  DELETE FROM auth.sessions WHERE user_id = p_profile_id;
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  SELECT jsonb_build_object('is_blocked', p.is_blocked, 'blocked_at', p.blocked_at, 'blocked_by', p.blocked_by)
    INTO v_new FROM profiles p WHERE p.id = p_profile_id;

  PERFORM public.admin_log_action('block_user', 'profile', p_profile_id, v_old, v_new,
                                  jsonb_build_object('sessions_ended', v_sessions));
  RETURN v_sessions;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_account_block(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The new way in: a reason, a Terms section, and the email on or off.
-- ---------------------------------------------------------------------------
-- The Terms section each reason breaks. Section 9 (child safety) only ever goes
-- with a risk to a minor. When the Terms are renumbered, change this and
-- features/admin/lib/blockReasons.ts together.
CREATE OR REPLACE FUNCTION public.block_reason_fits_section(p_reason_key text, p_section integer)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT coalesce(CASE p_reason_key
    WHEN 'impersonation'  THEN p_section = 5
    WHEN 'spam'           THEN p_section = 5
    WHEN 'harassment'     THEN p_section = 5
    WHEN 'false_identity' THEN p_section = 5
    WHEN 'fraud_danger'   THEN p_section = 5
    WHEN 'minor_risk'     THEN p_section = 9
    WHEN 'block_evasion'  THEN p_section = 8
    WHEN 'other'          THEN p_section IN (2, 4, 5)
  END, false);
$$;
REVOKE ALL ON FUNCTION public.block_reason_fits_section(text, integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_block_account(
  p_profile_id    uuid,
  p_reason_key    text,
  p_terms_section integer,
  p_member_text   text,
  p_internal_note text DEFAULT NULL,
  p_notify        boolean DEFAULT true,
  p_report_id     uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_text text := nullif(btrim(coalesce(p_member_text, '')), '');
  v_note text := nullif(btrim(coalesce(p_internal_note, '')), '');
  p record;
  r record;
  v_state text;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  IF p_reason_key IS NULL OR p_reason_key NOT IN ('impersonation', 'spam', 'harassment', 'false_identity',
                                                  'fraud_danger', 'minor_risk', 'block_evasion', 'other') THEN
    RAISE EXCEPTION 'A reason is required';
  END IF;
  IF NOT public.block_reason_fits_section(p_reason_key, p_terms_section) THEN
    RAISE EXCEPTION 'That section of the Terms does not go with this reason';
  END IF;
  -- The text is always written, also when the email waits: it is what will be sent later.
  IF v_text IS NULL OR char_length(v_text) NOT BETWEEN 3 AND 400 THEN
    RAISE EXCEPTION 'What the person reads must have 3 to 400 characters';
  END IF;
  IF char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'The internal note is too long';
  END IF;

  SELECT x.id, coalesce(x.is_blocked, false) AS blocked, x.frozen_minor_at IS NOT NULL AS frozen,
         CASE WHEN x.ui_language = 'es' THEN 'es' ELSE 'en' END AS lang
    INTO p FROM profiles x WHERE x.id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found: %', p_profile_id;
  END IF;

  -- An under-18 freeze has its own message; this email never goes to it.
  IF NOT coalesce(p_notify, true) AND NOT p.frozen AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'Without the email, an internal note is required';
  END IF;

  IF p_report_id IS NOT NULL THEN
    SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;
    IF r.status <> 'pending' THEN RAISE EXCEPTION 'This report was already reviewed'; END IF;
    IF r.target_id IS DISTINCT FROM p_profile_id THEN RAISE EXCEPTION 'The report is about another account'; END IF;
  END IF;

  IF p.blocked THEN
    -- Someone else got here first: their reason stays.
    v_state := NULL;
  ELSE
    PERFORM public.apply_account_block(p_profile_id, true);
    v_state := CASE WHEN p.frozen THEN 'none' ELSE 'pending' END;
    INSERT INTO account_block_notices
      (profile_id, former_profile_id, reason_key, terms_section, member_text, internal_note, language, email_state, blocked_by)
    VALUES (p_profile_id, p_profile_id, p_reason_key, p_terms_section, v_text, v_note, p.lang, v_state, auth.uid());
  END IF;

  IF p_report_id IS NOT NULL THEN
    PERFORM public.admin_resolve_report(p_report_id, 'resolved', NULL);
    -- The reason is kept with the block, which has its own period.
    UPDATE user_reports SET admin_note = 'Se bloqueó la cuenta.' WHERE id = p_report_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'already_blocked', p.blocked, 'email_state', v_state);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_block_account(uuid, text, integer, text, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_block_account(uuid, text, integer, text, text, boolean, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- The older way in, same signature and same answer.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_block_user(p_profile_id uuid, p_reason text DEFAULT NULL::text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_note text := nullif(left(btrim(coalesce(p_reason, '')), 1000), '');
  v_sessions integer;
BEGIN
  v_sessions := public.apply_account_block(p_profile_id, v_note IS NOT NULL);

  INSERT INTO account_block_notices (profile_id, former_profile_id, internal_note, language, email_state, blocked_by)
  SELECT p.id, p.id, v_note, CASE WHEN p.ui_language = 'es' THEN 'es' ELSE 'en' END,
         CASE WHEN p.frozen_minor_at IS NOT NULL THEN 'none' ELSE 'pending' END, auth.uid()
    FROM profiles p WHERE p.id = p_profile_id
  ON CONFLICT (profile_id) WHERE lifted_at IS NULL AND profile_id IS NOT NULL DO NOTHING;

  RETURN json_build_object('success', true, 'profile_id', p_profile_id, 'blocked_at', now(), 'sessions_ended', v_sessions);
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_block_user(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_block_user(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_unblock_user(p_profile_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_old_data jsonb;
  v_was_blocked boolean;
  v_frozen_minor boolean;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  SELECT jsonb_build_object('is_blocked', p.is_blocked, 'blocked_at', p.blocked_at, 'blocked_by', p.blocked_by),
         coalesce(p.is_blocked, false), p.frozen_minor_at IS NOT NULL
    INTO v_old_data, v_was_blocked, v_frozen_minor
    FROM profiles p WHERE p.id = p_profile_id;
  IF v_old_data IS NULL THEN
    RAISE EXCEPTION 'Profile not found: %', p_profile_id;
  END IF;

  UPDATE profiles
     SET is_blocked = false, blocked_at = NULL, blocked_reason = NULL, blocked_by = NULL, updated_at = now()
   WHERE id = p_profile_id;

  -- Lift the access ban, unless the age gate holds its own ban on the account.
  IF NOT coalesce(v_frozen_minor, false) THEN
    UPDATE auth.users SET banned_until = NULL WHERE id = p_profile_id;
  END IF;

  -- An unblocked account is no longer "removed": clear the marker so the chat
  -- stops showing the removed-account notice (audit 2026-10-06).
  DELETE FROM removed_account_notices WHERE profile_id = p_profile_id;

  -- The block ends: its 12 months start, an unsent email no longer applies,
  -- and the person is told that the account is open again.
  UPDATE account_block_notices
     SET lifted_at = now(),
         purge_after = now() + interval '12 months',
         email_state = CASE WHEN email_state = 'sent' THEN 'sent' ELSE 'none' END,
         reopen_state = CASE WHEN v_was_blocked AND NOT coalesce(v_frozen_minor, false) THEN 'pending' ELSE 'none' END
   WHERE profile_id = p_profile_id AND lifted_at IS NULL;

  PERFORM public.admin_log_action(
    'unblock_user', 'profile', p_profile_id, v_old_data,
    jsonb_build_object('is_blocked', false, 'blocked_at', NULL, 'blocked_by', NULL),
    jsonb_build_object('access_restored', NOT coalesce(v_frozen_minor, false))
  );

  RETURN json_build_object('success', true, 'profile_id', p_profile_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_unblock_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_unblock_user(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- What the block sheet and the account's page need. Opening it is logged:
-- it carries the internal note.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.block_email_shown_state(p_state text, p_attempted_at timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  -- A send that never came back is not "sending" for ever.
  SELECT CASE WHEN p_state = 'sending' AND p_attempted_at < now() - interval '2 minutes' THEN 'failed' ELSE p_state END;
$$;
REVOKE ALL ON FUNCTION public.block_email_shown_state(text, timestamptz) FROM PUBLIC, anon, authenticated;

-- 'unknown': the send never came back, or the mail service gave no clear answer.
CREATE OR REPLACE FUNCTION public.block_email_shown_error(p_state text, p_attempted_at timestamptz, p_error text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE WHEN public.block_email_shown_state(p_state, p_attempted_at) <> 'failed' THEN NULL
              WHEN p_state = 'sending' THEN 'unknown'
              ELSE coalesce(p_error, 'unknown') END;
$$;
REVOKE ALL ON FUNCTION public.block_email_shown_error(text, timestamptz, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_block_state(p_profile_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_out jsonb;
  v_notice jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role,
           'language', CASE WHEN p.ui_language = 'es' THEN 'es' ELSE 'en' END,
           'blocked', coalesce(p.is_blocked, false), 'frozen', p.frozen_minor_at IS NOT NULL,
           'is_self', p.id = auth.uid())
    INTO v_out FROM profiles p WHERE p.id = p_profile_id;
  IF v_out IS NULL THEN
    RAISE EXCEPTION 'Profile not found: %', p_profile_id;
  END IF;

  -- The block in force, or the last one that was lifted.
  SELECT jsonb_build_object(
           'reason_key', n.reason_key, 'terms_section', n.terms_section, 'member_text', n.member_text,
           'internal_note', n.internal_note, 'language', n.language, 'blocked_at', n.blocked_at,
           'email_state', public.block_email_shown_state(n.email_state, n.email_attempted_at),
           'email_error', public.block_email_shown_error(n.email_state, n.email_attempted_at, n.email_error),
           'email_error_at', n.email_error_at, 'email_sent_at', n.email_sent_at, 'email_attempted_at', n.email_attempted_at,
           'lifted_at', n.lifted_at,
           'reopen_state', public.block_email_shown_state(n.reopen_state, n.reopen_attempted_at),
           'reopen_error', public.block_email_shown_error(n.reopen_state, n.reopen_attempted_at, n.reopen_error),
           'reopen_error_at', n.reopen_error_at, 'reopen_sent_at', n.reopen_sent_at, 'reopen_attempted_at', n.reopen_attempted_at)
    INTO v_notice
    FROM account_block_notices n
   WHERE n.profile_id = p_profile_id
   ORDER BY (n.lifted_at IS NULL) DESC, n.blocked_at DESC
   LIMIT 1;

  IF v_notice IS NOT NULL THEN
    INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
    VALUES (auth.uid(), 'open_block_record', 'profile', p_profile_id, '{}'::jsonb);
  END IF;
  RETURN v_out || jsonb_build_object('notice', v_notice);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_block_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_block_state(uuid) TO authenticated;

-- "Conviene mirar": people who were not told yet. No name, no reason, no note.
CREATE OR REPLACE FUNCTION public.admin_get_block_emails_waiting()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('profile_id', w.profile_id, 'role', w.role,
                                        'kind', w.kind, 'state', w.state,
                                        'unknown', coalesce(w.error = 'unknown', false), 'since', w.since)
                     ORDER BY w.since, w.profile_id)
      FROM (
        SELECT n.profile_id, p.role, 'closed' AS kind,
               public.block_email_shown_state(n.email_state, n.email_attempted_at) AS state,
               public.block_email_shown_error(n.email_state, n.email_attempted_at, n.email_error) AS error, n.blocked_at AS since
          FROM account_block_notices n JOIN profiles p ON p.id = n.profile_id
         WHERE n.lifted_at IS NULL AND p.frozen_minor_at IS NULL
        UNION ALL
        SELECT n.profile_id, p.role, 'reopened',
               public.block_email_shown_state(n.reopen_state, n.reopen_attempted_at),
               public.block_email_shown_error(n.reopen_state, n.reopen_attempted_at, n.reopen_error), n.lifted_at
          FROM account_block_notices n JOIN profiles p ON p.id = n.profile_id
         WHERE n.lifted_at IS NOT NULL AND NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL
      ) w
     WHERE w.state IN ('pending', 'failed')
       -- Nobody can be told at an address that takes no mail: nothing to do here.
       AND coalesce(w.error, '') NOT IN ('bounced', 'complained', 'no_address')
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_block_emails_waiting() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_block_emails_waiting() TO authenticated;

-- Write or correct what the person will read, before it is sent.
CREATE OR REPLACE FUNCTION public.admin_set_block_email(p_profile_id uuid, p_reason_key text, p_terms_section integer, p_member_text text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_text text := nullif(btrim(coalesce(p_member_text, '')), '');
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  IF NOT public.block_reason_fits_section(p_reason_key, p_terms_section) OR v_text IS NULL OR char_length(v_text) NOT BETWEEN 3 AND 400 THEN
    RAISE EXCEPTION 'A reason, a section and a text of 3 to 400 characters are required';
  END IF;
  UPDATE account_block_notices n
     SET reason_key = p_reason_key, terms_section = p_terms_section, member_text = v_text,
         email_state = 'pending', email_error = NULL, email_error_at = NULL
    FROM profiles p
   WHERE n.profile_id = p_profile_id AND p.id = n.profile_id AND n.lifted_at IS NULL AND p.frozen_minor_at IS NULL
     AND public.block_email_shown_state(n.email_state, n.email_attempted_at) IN ('none', 'pending', 'failed')
     -- It may have left: what is sent again must be the same text.
     AND coalesce(public.block_email_shown_error(n.email_state, n.email_attempted_at, n.email_error), '') <> 'unknown';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This email was already sent or does not apply';
  END IF;
  UPDATE profiles SET blocked_reason = 'recorded' WHERE id = p_profile_id AND is_blocked;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_block_email(uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_block_email(uuid, text, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Sending, for the server function only. Taking the row first means two
-- clicks never send two emails.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_block_email(p_profile_id uuid, p_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_out jsonb;
BEGIN
  IF p_kind = 'closed' THEN
    UPDATE account_block_notices n
       SET email_state = 'sending', email_attempted_at = now(), email_error = NULL, email_error_at = NULL
      FROM profiles p
     WHERE n.profile_id = p_profile_id AND p.id = n.profile_id AND n.lifted_at IS NULL
       AND p.is_blocked AND p.frozen_minor_at IS NULL
       AND n.reason_key IS NOT NULL AND n.terms_section IS NOT NULL AND n.member_text IS NOT NULL
       AND public.block_email_shown_state(n.email_state, n.email_attempted_at) IN ('pending', 'failed')
    RETURNING jsonb_build_object('notice_id', n.id, 'reason_key', n.reason_key, 'terms_section', n.terms_section,
                                 'member_text', n.member_text, 'language', n.language, 'role', p.role, 'sent_at', n.email_sent_at) INTO v_out;
  ELSIF p_kind = 'reopened' THEN
    UPDATE account_block_notices n
       SET reopen_state = 'sending', reopen_attempted_at = now(), reopen_error = NULL, reopen_error_at = NULL
      FROM profiles p
     WHERE n.id = (SELECT x.id FROM account_block_notices x
                    WHERE x.profile_id = p_profile_id AND x.lifted_at IS NOT NULL
                    ORDER BY x.lifted_at DESC LIMIT 1)
       AND p.id = n.profile_id AND NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL
       AND public.block_email_shown_state(n.reopen_state, n.reopen_attempted_at) IN ('pending', 'failed')
    RETURNING jsonb_build_object('notice_id', n.id, 'language', CASE WHEN p.ui_language = 'es' THEN 'es' ELSE 'en' END,
                                 'role', p.role, 'sent_at', n.reopen_sent_at) INTO v_out;
  ELSE
    RAISE EXCEPTION 'Unknown email';
  END IF;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_block_email(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_block_email(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_block_email(p_notice_id uuid, p_kind text, p_sent boolean, p_error text DEFAULT NULL, p_error_at timestamptz DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE account_block_notices
     SET email_state     = CASE WHEN p_kind = 'closed' THEN CASE WHEN p_sent THEN 'sent' ELSE 'failed' END ELSE email_state END,
         email_sent_at   = CASE WHEN p_kind = 'closed' AND p_sent THEN now() ELSE email_sent_at END,
         email_error     = CASE WHEN p_kind = 'closed' THEN CASE WHEN p_sent THEN NULL ELSE left(p_error, 40) END ELSE email_error END,
         email_error_at  = CASE WHEN p_kind = 'closed' THEN CASE WHEN p_sent THEN NULL ELSE p_error_at END ELSE email_error_at END,
         reopen_state    = CASE WHEN p_kind = 'reopened' THEN CASE WHEN p_sent THEN 'sent' ELSE 'failed' END ELSE reopen_state END,
         reopen_sent_at  = CASE WHEN p_kind = 'reopened' AND p_sent THEN now() ELSE reopen_sent_at END,
         reopen_error    = CASE WHEN p_kind = 'reopened' THEN CASE WHEN p_sent THEN NULL ELSE left(p_error, 40) END ELSE reopen_error END,
         reopen_error_at = CASE WHEN p_kind = 'reopened' THEN CASE WHEN p_sent THEN NULL ELSE p_error_at END ELSE reopen_error_at END
   WHERE id = p_notice_id;
$$;
REVOKE ALL ON FUNCTION public.finish_block_email(uuid, text, boolean, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_block_email(uuid, text, boolean, text, timestamptz) TO service_role;

-- Can this address take an email about its own account? Only a permanent bounce
-- or a spam complaint says no (Legal, 2026-12-25). A temporary bounce, or one
-- we cannot classify, does not. A release forgives the bounces before it.
CREATE OR REPLACE FUNCTION public.account_mail_refusal(p_email text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object('cause', x.cause, 'at', x.at) FROM (
    SELECT 'complained' AS cause, coalesce((SELECT max(e.occurred_at) FROM email_events e
                                             WHERE e.resend_email_id = s.resend_email_id AND e.event_type = 'complained'), s.created_at) AS at
      FROM email_sends s
     WHERE s.recipient_email IN (p_email, lower(p_email)) AND s.status = 'complained'
    UNION ALL
    SELECT 'bounced', e.occurred_at
      FROM email_sends s JOIN email_events e ON e.resend_email_id = s.resend_email_id
     WHERE s.recipient_email IN (p_email, lower(p_email)) AND s.status = 'bounced'
       AND e.event_type = 'bounced' AND e.raw_payload->'data'->'bounce'->>'type' = 'Permanent'
       AND NOT EXISTS (SELECT 1 FROM email_suppression_releases r
                        WHERE r.email = lower(p_email) AND s.created_at <= r.released_at)
  ) x ORDER BY x.at DESC LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.account_mail_refusal(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_mail_refusal(text) TO service_role;

-- The email left and came back (resend-webhook). It stops reading as sent; a
-- temporary failure can be retried from "Conviene mirar".
CREATE OR REPLACE FUNCTION public.record_block_email_bounce(p_profile_id uuid, p_kind text, p_permanent boolean, p_at timestamptz)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE account_block_notices n
     SET email_state     = CASE WHEN p_kind = 'closed' THEN 'failed' ELSE n.email_state END,
         email_error     = CASE WHEN p_kind = 'closed' THEN v.error ELSE n.email_error END,
         email_error_at  = CASE WHEN p_kind = 'closed' THEN p_at ELSE n.email_error_at END,
         reopen_state    = CASE WHEN p_kind = 'reopened' THEN 'failed' ELSE n.reopen_state END,
         reopen_error    = CASE WHEN p_kind = 'reopened' THEN v.error ELSE n.reopen_error END,
         reopen_error_at = CASE WHEN p_kind = 'reopened' THEN p_at ELSE n.reopen_error_at END
    FROM (SELECT CASE WHEN p_permanent THEN 'bounced' ELSE 'temporary' END AS error) v
   WHERE n.id = (SELECT x.id FROM account_block_notices x WHERE x.profile_id = p_profile_id
                    AND ((p_kind = 'closed' AND x.email_state = 'sent') OR (p_kind = 'reopened' AND x.reopen_state = 'sent'))
                  ORDER BY x.blocked_at DESC LIMIT 1);
$$;
REVOKE ALL ON FUNCTION public.record_block_email_bounce(uuid, text, boolean, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_block_email_bounce(uuid, text, boolean, timestamptz) TO service_role;

-- ---------------------------------------------------------------------------
-- One report: also whether the reported post has photos.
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
        'hidden', (v_preview->>'takedown_id') IS NOT NULL,
        -- Hiding a post deletes its photos 30 days later: the sheet says so.
        'has_photos', r.content_type = 'post' AND EXISTS (
          SELECT 1 FROM user_posts up WHERE up.id = r.content_id
             AND jsonb_typeof(up.images) = 'array' AND jsonb_array_length(up.images) > 0));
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

-- ---------------------------------------------------------------------------
-- How long it is kept
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.keep_block_record_on_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE account_block_notices
     SET account_deleted_at = now(),
         purge_after = coalesce(purge_after, now() + interval '12 months')
   WHERE profile_id = OLD.id;
  UPDATE banned_emails SET account_deleted_at = now()
   WHERE source_profile_id = OLD.id AND account_deleted_at IS NULL;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_block_record_on_profile_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_keep_block_record_on_profile_delete ON public.profiles;
CREATE TRIGGER trg_keep_block_record_on_profile_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.keep_block_record_on_profile_delete();

CREATE OR REPLACE FUNCTION public.purge_expired_block_records()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_notices integer;
  v_emails integer;
BEGIN
  DELETE FROM account_block_notices WHERE purge_after < now();
  GET DIAGNOSTICS v_notices = ROW_COUNT;
  -- The address and the date stay: they are what keeps the ban working.
  UPDATE banned_emails SET reason = NULL, source_profile_id = NULL
   WHERE account_deleted_at < now() - interval '12 months'
     AND (reason IS NOT NULL OR source_profile_id IS NOT NULL);
  GET DIAGNOSTICS v_emails = ROW_COUNT;
  RETURN jsonb_build_object('notices', v_notices, 'banned_emails', v_emails);
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_block_records() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_block_records() TO service_role;

DO $cron$
BEGIN
  PERFORM cron.schedule('purge_expired_block_records_daily', '29 3 * * *',
    $job$SELECT public.purge_expired_block_records();$job$);
EXCEPTION
  WHEN undefined_function OR invalid_schema_name THEN
    RAISE NOTICE 'pg_cron not available; purge_expired_block_records_daily not scheduled';
END
$cron$;

-- ---------------------------------------------------------------------------
-- Accounts blocked before this: their text moves off the profile row. Nothing
-- is sent to them and nothing shows as waiting.
-- ---------------------------------------------------------------------------
INSERT INTO public.account_block_notices
  (profile_id, former_profile_id, internal_note, language, email_state, blocked_by, blocked_at)
SELECT p.id, p.id, nullif(btrim(coalesce(p.blocked_reason, '')), ''),
       CASE WHEN p.ui_language = 'es' THEN 'es' ELSE 'en' END, 'none', p.blocked_by, coalesce(p.blocked_at, now())
  FROM public.profiles p WHERE p.is_blocked;

UPDATE public.profiles SET blocked_reason = 'recorded'
 WHERE is_blocked AND nullif(btrim(coalesce(blocked_reason, '')), '') IS NOT NULL;

DO $check$
BEGIN
  IF has_table_privilege('authenticated', 'public.account_block_notices', 'SELECT')
     OR has_table_privilege('anon', 'public.account_block_notices', 'SELECT') THEN
    RAISE EXCEPTION 'account_block_notices is readable through the API';
  END IF;
END
$check$;
