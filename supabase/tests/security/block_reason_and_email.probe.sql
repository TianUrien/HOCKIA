-- Probe for 20261226100000: a block's reason and email.
-- Run on STAGING only (fixture ids are the E2E accounts there) via execute_sql,
-- as postgres. One transaction that the final RAISE rolls back.

DO $probe$
DECLARE
  c_admin  constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  c_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  claims_admin text := json_build_object('sub', c_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text;
  claims_player text := json_build_object('sub', c_player, 'role', 'authenticated')::text;
  o text := ''; j jsonb; n int; t text; v_notice uuid; v_report uuid; f text; b boolean;
BEGIN
  -- A. Who can do what
  PERFORM set_config('request.jwt.claims', claims_player, true);
  FOREACH f IN ARRAY ARRAY[
    format('SELECT public.admin_block_account(%L, ''spam'', 5, ''Probe text.'')', c_admin),
    format('SELECT public.admin_get_block_state(%L)', c_admin),
    'SELECT public.admin_get_block_emails_waiting()',
    format('SELECT public.admin_set_block_email(%L, ''spam'', 5, ''Probe text.'')', c_admin)] LOOP
    BEGIN EXECUTE f; o := o || E'\nFAIL A not refused: ' || f;
    EXCEPTION WHEN OTHERS THEN o := o || format(E'\n%s A refused: %s', CASE WHEN sqlerrm ILIKE '%Unauthorized%' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 45)); END;
  END LOOP;
  SELECT has_table_privilege('authenticated', 'public.account_block_notices', 'SELECT')
      OR has_function_privilege('authenticated', 'public.claim_block_email(uuid, text)', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.finish_block_email(uuid, text, boolean, text, timestamptz)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.account_mail_refusal(text)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.record_block_email_bounce(uuid, text, boolean, timestamptz)', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.apply_account_block(uuid, boolean)', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.purge_expired_block_records()', 'EXECUTE')
      OR has_function_privilege('anon', 'public.admin_block_account(uuid, text, integer, text, text, boolean, uuid)', 'EXECUTE') INTO b;
  o := o || format(E'\n%s A5 nothing internal is open to clients', CASE WHEN b THEN 'FAIL' ELSE 'PASS' END);

  PERFORM set_config('request.jwt.claims', claims_admin, true);
  -- B. What is required
  FOREACH f IN ARRAY ARRAY[
    format('SELECT public.admin_block_account(%L, NULL, 5, ''Probe text.'')', c_player),
    format('SELECT public.admin_block_account(%L, ''made_up'', 5, ''Probe text.'')', c_player),
    format('SELECT public.admin_block_account(%L, ''other'', NULL, ''Probe text.'')', c_player),
    format('SELECT public.admin_block_account(%L, ''other'', 9, ''Probe text.'')', c_player),
    format('SELECT public.admin_block_account(%L, ''other'', 6, ''Probe text.'')', c_player),
    format('SELECT public.admin_block_account(%L, ''spam'', 9, ''Probe text.'')', c_player),
    format('SELECT public.admin_block_account(%L, ''minor_risk'', 5, ''Probe text.'')', c_player),
    format('SELECT public.admin_block_account(%L, ''spam'', 5, ''  '')', c_player),
    format('SELECT public.admin_block_account(%L, ''minor_risk'', 9, ''Probe text.'', '' '', false)', c_player),
    format('SELECT public.admin_block_account(%L, ''spam'', 5, ''Probe text.'')', c_admin)] LOOP
    BEGIN EXECUTE f; o := o || E'\nFAIL B accepted: ' || f;
    EXCEPTION WHEN OTHERS THEN o := o || E'\nPASS B refused: ' || left(sqlerrm, 60); END;
  END LOOP;
  SELECT count(*) INTO n FROM profiles WHERE id = c_player AND is_blocked;
  o := o || format(E'\n%s B7 a refused block changes nothing', CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END);

  -- C. Block from a report, telling the person
  INSERT INTO user_reports (reporter_id, target_id, content_type, category, reason)
  VALUES (c_admin, c_player, 'user', 'spam', 'probe report') RETURNING id INTO v_report;
  j := public.admin_block_account(c_player, 'spam', 5, 'SECRETTEXT one.', 'SECRETNOTE', true, v_report);
  o := o || format(E'\n%s C1 %s', CASE WHEN j->>'email_state' = 'pending' AND NOT (j->>'already_blocked')::boolean THEN 'PASS' ELSE 'FAIL' END, j);
  SELECT blocked_reason INTO t FROM profiles WHERE id = c_player;
  o := o || format(E'\n%s C2 profile says only "%s"', CASE WHEN t = 'recorded' THEN 'PASS' ELSE 'FAIL' END, t);
  SELECT count(*) INTO n FROM admin_audit_logs WHERE target_id IN (c_player, v_report) AND created_at >= now()
     AND (old_data::text || new_data::text || metadata::text) ~ 'SECRET|blocked_reason|"reason"';
  o := o || format(E'\n%s C3 reason, note and text are not in the audit log (%s)', CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, n);
  SELECT count(*) INTO n FROM admin_audit_logs WHERE target_id = c_player AND action = 'block_user' AND created_at >= now();
  o := o || format(E'\n%s C4 the block itself is in the audit log', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);
  SELECT status || '/' || admin_note INTO t FROM user_reports WHERE id = v_report;
  o := o || format(E'\n%s C5 report: %s', CASE WHEN t LIKE 'resolved/%' AND t NOT LIKE '%SECRET%' THEN 'PASS' ELSE 'FAIL' END, t);
  SELECT count(*) INTO n FROM banned_emails WHERE source_profile_id = c_player AND coalesce(reason, '') NOT LIKE '%SECRET%';
  o := o || format(E'\n%s C6 the address is banned, without the reason', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);
  SELECT count(*) INTO n FROM auth.users WHERE id = c_player AND banned_until > now() + interval '50 years';
  o := o || format(E'\n%s C7 sign-in closed', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);
  j := public.admin_block_account(c_player, 'harassment', 5, 'Another text.', NULL, true);
  SELECT count(*) INTO n FROM account_block_notices WHERE profile_id = c_player;
  o := o || format(E'\n%s C8 a second block keeps the first reason (%s)', CASE WHEN (j->>'already_blocked')::boolean AND n = 1 THEN 'PASS' ELSE 'FAIL' END, j);

  -- D. The email: taken once, then written down
  SELECT count(*) INTO n FROM jsonb_array_elements(public.admin_get_block_emails_waiting()) w WHERE w->>'profile_id' = c_player::text;
  o := o || format(E'\n%s D1 waits in "Conviene mirar"', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);
  j := public.claim_block_email(c_player, 'closed'); v_notice := (j->>'notice_id')::uuid;
  o := o || format(E'\n%s D2 first claim has the text; second gets nothing', CASE WHEN j->>'member_text' = 'SECRETTEXT one.' AND public.claim_block_email(c_player, 'closed') IS NULL THEN 'PASS' ELSE 'FAIL' END);
  PERFORM public.finish_block_email(v_notice, 'closed', false, 'provider');
  j := public.admin_get_block_state(c_player);
  o := o || format(E'\n%s D3 failed: %s/%s', CASE WHEN j->'notice'->>'email_state' = 'failed' THEN 'PASS' ELSE 'FAIL' END, j->'notice'->>'email_state', j->'notice'->>'email_error');
  PERFORM public.claim_block_email(c_player, 'closed');
  UPDATE account_block_notices SET email_attempted_at = now() - interval '5 minutes' WHERE id = v_notice;
  j := public.admin_get_block_state(c_player);
  o := o || format(E'\n%s D4 a send that never came back reads as failed, unknown', CASE WHEN j->'notice'->>'email_state' = 'failed' AND j->'notice'->>'email_error' = 'unknown' THEN 'PASS' ELSE 'FAIL' END);
  BEGIN PERFORM public.admin_set_block_email(c_player, 'spam', 5, 'Changed.'); o := o || E'\nFAIL D4b text changed when it may have left';
  EXCEPTION WHEN OTHERS THEN o := o || E'\nPASS D4b when it may have left, the text cannot change'; END;
  UPDATE account_block_notices SET email_state = 'failed', email_error = 'bounced' WHERE id = v_notice;
  o := o || format(E'\n%s D4c an address that takes no mail is not in "Conviene mirar"', CASE WHEN NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.admin_get_block_emails_waiting()) w WHERE w->>'profile_id' = c_player::text) THEN 'PASS' ELSE 'FAIL' END);
  UPDATE account_block_notices SET email_state = 'sent', email_error = NULL, email_sent_at = now() WHERE id = v_notice;
  PERFORM public.record_block_email_bounce(c_player, 'closed', false, now());
  o := o || format(E'\n%s D4d it left and bounced for now: back in "Conviene mirar"', CASE WHEN EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.admin_get_block_emails_waiting()) w WHERE w->>'profile_id' = c_player::text AND w->>'state' = 'failed' AND NOT (w->>'unknown')::boolean) THEN 'PASS' ELSE 'FAIL' END);
  UPDATE account_block_notices SET email_state = 'sent' WHERE id = v_notice;
  PERFORM public.record_block_email_bounce(c_player, 'closed', true, now());
  o := o || format(E'\n%s D4e it bounced for good: out of the list, with its date', CASE WHEN NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.admin_get_block_emails_waiting()) w WHERE w->>'profile_id' = c_player::text)
    AND public.admin_get_block_state(c_player)->'notice'->>'email_error_at' IS NOT NULL THEN 'PASS' ELSE 'FAIL' END);
  INSERT INTO email_sends (resend_email_id, template_key, recipient_email, subject, status, created_at)
    VALUES ('probe-t', 'probe', 'probe-refusal@example.test', 'probe', 'bounced', now() - interval '3 days'), ('probe-u', 'probe', 'probe-refusal@example.test', 'probe', 'unsubscribed', now());
  INSERT INTO email_events (resend_email_id, event_type, raw_payload, occurred_at) VALUES ('probe-t', 'bounced', '{"data":{"bounce":{"type":"Transient"}}}', now() - interval '3 days');
  o := o || format(E'\n%s D4f a temporary bounce or an unsubscribe does not stop an account email', CASE WHEN public.account_mail_refusal('Probe-Refusal@example.test') IS NULL THEN 'PASS' ELSE 'FAIL' END);
  UPDATE email_events SET raw_payload = '{"data":{"bounce":{"type":"Permanent"}}}' WHERE resend_email_id = 'probe-t';
  o := o || format(E'\n%s D4g a permanent bounce does', CASE WHEN public.account_mail_refusal('probe-refusal@example.test')->>'cause' = 'bounced' THEN 'PASS' ELSE 'FAIL' END);
  INSERT INTO email_suppression_releases (email, profile_id, released_at, reason) VALUES ('probe-refusal@example.test', c_player, now() - interval '1 day', 'probe');
  o := o || format(E'\n%s D4h a release forgives it', CASE WHEN public.account_mail_refusal('probe-refusal@example.test') IS NULL THEN 'PASS' ELSE 'FAIL' END);
  UPDATE email_sends SET status = 'complained' WHERE resend_email_id = 'probe-t';
  o := o || format(E'\n%s D4i a spam complaint is never forgiven', CASE WHEN public.account_mail_refusal('probe-refusal@example.test')->>'cause' = 'complained' THEN 'PASS' ELSE 'FAIL' END);
  PERFORM public.claim_block_email(c_player, 'closed');
  PERFORM public.finish_block_email(v_notice, 'closed', true);
  o := o || format(E'\n%s D5 sent once: no more claims, no longer waiting', CASE WHEN public.claim_block_email(c_player, 'closed') IS NULL
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.admin_get_block_emails_waiting()) w WHERE w->>'profile_id' = c_player::text) THEN 'PASS' ELSE 'FAIL' END);
  BEGIN PERFORM public.admin_set_block_email(c_player, 'spam', 5, 'Changed after.'); o := o || E'\nFAIL D6 text changed after it was sent';
  EXCEPTION WHEN OTHERS THEN o := o || E'\nPASS D6 a sent text cannot change'; END;

  -- E. Unblock
  PERFORM public.admin_unblock_user(c_player);
  SELECT count(*) INTO n FROM account_block_notices WHERE id = v_notice AND lifted_at IS NOT NULL AND email_state = 'sent'
     AND reopen_state = 'pending' AND purge_after BETWEEN now() + interval '11 months' AND now() + interval '13 months';
  o := o || format(E'\n%s E1 lifted: 12 months start and the second email waits', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);
  j := public.claim_block_email(c_player, 'reopened');
  PERFORM public.finish_block_email((j->>'notice_id')::uuid, 'reopened', true);
  SELECT reopen_state INTO t FROM account_block_notices WHERE id = v_notice;
  o := o || format(E'\n%s E2 reopened email: %s', CASE WHEN t = 'sent' THEN 'PASS' ELSE 'FAIL' END, t);
  SELECT count(*) INTO n FROM auth.users WHERE id = c_player AND banned_until IS NULL;
  o := o || format(E'\n%s E3 sign-in open again', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);

  -- F. The older admin pages still work, and leave the email waiting
  PERFORM public.admin_block_user(c_player, 'old page text');
  SELECT count(*) INTO n FROM account_block_notices WHERE profile_id = c_player AND lifted_at IS NULL AND internal_note = 'old page text' AND email_state = 'pending' AND reason_key IS NULL;
  o := o || format(E'\n%s F1 old block recorded as a note', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);
  o := o || format(E'\n%s F2 no email without a text', CASE WHEN public.claim_block_email(c_player, 'closed') IS NULL THEN 'PASS' ELSE 'FAIL' END);
  PERFORM public.admin_set_block_email(c_player, 'block_evasion', 8, 'Written later.');
  j := public.claim_block_email(c_player, 'closed');
  o := o || format(E'\n%s F3 written later, then sendable', CASE WHEN j->>'member_text' = 'Written later.' THEN 'PASS' ELSE 'FAIL' END);

  -- G. A frozen under-18 account never gets either email
  PERFORM public.admin_unblock_user(c_player);
  UPDATE profiles SET frozen_minor_at = now() WHERE id = c_player;
  j := public.admin_block_account(c_player, 'spam', 5, 'Probe text.', NULL, true);
  o := o || format(E'\n%s G1 frozen: %s, nothing to claim', CASE WHEN j->>'email_state' = 'none' AND public.claim_block_email(c_player, 'closed') IS NULL THEN 'PASS' ELSE 'FAIL' END, j->>'email_state');
  PERFORM public.admin_unblock_user(c_player);
  o := o || format(E'\n%s G2 frozen: no reopened email', CASE WHEN public.claim_block_email(c_player, 'reopened') IS NULL THEN 'PASS' ELSE 'FAIL' END);
  UPDATE profiles SET frozen_minor_at = NULL WHERE id = c_player;

  -- H. The periods (the delete is simulated on the trigger's own rows)
  PERFORM public.admin_block_account(c_player, 'spam', 5, 'Probe text.', NULL, true);
  SELECT count(*) INTO n FROM account_block_notices WHERE profile_id = c_player AND lifted_at IS NULL AND purge_after IS NULL;
  o := o || format(E'\n%s H1 in force: no end date', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);
  UPDATE account_block_notices SET purge_after = now() - interval '1 day' WHERE id = v_notice;
  UPDATE banned_emails SET account_deleted_at = now() - interval '13 months' WHERE source_profile_id = c_player;
  j := public.purge_expired_block_records();
  SELECT count(*) INTO n FROM account_block_notices WHERE id = v_notice;
  o := o || format(E'\n%s H2 purge: %s', CASE WHEN n = 0 AND (j->>'banned_emails')::int = 1 THEN 'PASS' ELSE 'FAIL' END, j);
  SELECT count(*) INTO n FROM banned_emails WHERE reason IS NULL AND source_profile_id IS NULL;
  o := o || format(E'\n%s H3 the banned address itself stays', CASE WHEN n >= 1 THEN 'PASS' ELSE 'FAIL' END);
  SELECT count(*) INTO n FROM pg_trigger WHERE tgname = 'trg_keep_block_record_on_profile_delete' AND tgrelid = 'public.profiles'::regclass;
  o := o || format(E'\n%s H4 the deletion trigger is in place', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END);

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE EXCEPTION 'PROBE RESULTS:%', o;
END
$probe$;
