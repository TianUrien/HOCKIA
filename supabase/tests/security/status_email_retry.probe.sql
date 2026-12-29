-- Probe: an application email refused for speed is queued again, three times at
-- most, finished rows let go of their notifications, and a blocked or frozen
-- account is never queued (20270111100000).
-- Run against staging after the migration. Rolled back.
-- Expected: "status email retry: all ok".
BEGIN;
-- Nothing may be sent while this runs: no trigger fires in this transaction.
SET LOCAL session_replication_role = replica;
DO $t$
DECLARE
  v_fn text := 'public.enqueue_application_status_emails()';
  v_who uuid[]; v_n uuid[] := '{}'; v_id uuid; v_i int; v_old timestamptz := date_trunc('second', now()) - interval '30 minutes'; v_a int;
BEGIN
  IF has_function_privilege('anon', v_fn, 'execute') OR has_function_privilege('authenticated', v_fn, 'execute') THEN RAISE EXCEPTION 'FAIL: members can run it'; END IF;
  UPDATE application_response_settings SET status_emails_enabled = true;
  SELECT array_agg(id) INTO v_who FROM (SELECT id FROM profiles WHERE role = 'player' AND email IS NOT NULL AND notify_applications AND NOT profile_is_hidden(is_blocked, frozen_minor_at) ORDER BY id LIMIT 6) p;
  IF cardinality(v_who) < 6 THEN RAISE EXCEPTION 'FAIL: not enough players to test with'; END IF;
  -- Leave only the rows of this probe to pick.
  UPDATE profile_notifications SET emailed_at = now() WHERE emailed_at IS NULL;
  UPDATE application_status_email_queue SET processed_at = now() WHERE processed_at IS NULL;

  FOR v_i IN 1..6 LOOP
    INSERT INTO profile_notifications (recipient_profile_id, kind, metadata, emailed_at, created_at)
    VALUES (v_who[v_i], 'vacancy_application_status', '{"status":"rejected"}', v_old, now() - interval '1 hour') RETURNING id INTO v_id;
    v_n := v_n || v_id;
  END LOOP;
  INSERT INTO application_status_email_queue (recipient_id, batch_ts, notification_ids, attempts, last_error, created_at) VALUES
    (v_who[1], v_old, ARRAY[v_n[1]], 1, 'Resend API error: 429 - x', now() - interval '30 minutes'),  -- again
    (v_who[2], v_old, ARRAY[v_n[2]], 3, 'Resend API error: 429 - x', now() - interval '30 minutes'),  -- tries spent
    (v_who[3], v_old, ARRAY[v_n[3]], 1, 'Resend API error: 500 - x', now() - interval '30 minutes'),  -- may have left
    (v_who[4], v_old, ARRAY[v_n[4]], 1, 'Resend API error: 429 - x', now() - interval '25 hours'),    -- too old
    (v_who[5], v_old, ARRAY[v_n[5]], 0, NULL, now() - interval '30 minutes');                         -- still on its way
  -- The sixth has news since: its notification no longer belongs to the refused batch.
  INSERT INTO application_status_email_queue (recipient_id, batch_ts, notification_ids, attempts, last_error, created_at)
  VALUES (v_who[6], v_old - interval '1 hour', ARRAY[v_n[6]], 1, 'Resend API error: 429 - x', now() - interval '90 minutes');

  PERFORM enqueue_application_status_emails();

  IF (SELECT array_agg(recipient_id) FROM application_status_email_queue WHERE batch_ts > v_old AND notification_ids && v_n) IS DISTINCT FROM ARRAY[v_who[1]] THEN RAISE EXCEPTION 'FAIL: the wrong ones were queued again'; END IF;
  SELECT attempts INTO v_a FROM application_status_email_queue WHERE batch_ts > v_old AND recipient_id = v_who[1] AND notification_ids && v_n;
  IF v_a <> 1 THEN RAISE EXCEPTION 'FAIL: the tries were not carried over (%)', v_a; END IF;
  IF (SELECT array_agg(recipient_id ORDER BY batch_ts) FROM application_status_email_queue WHERE processed_at IS NULL AND notification_ids && v_n) IS DISTINCT FROM ARRAY[v_who[5], v_who[1]] THEN RAISE EXCEPTION 'FAIL: wrong rows left open'; END IF;
  IF (SELECT count(*) FROM application_status_email_queue WHERE notification_ids && v_n AND last_error LIKE 'Resend%' AND processed_at IS NOT NULL) <> 5 THEN RAISE EXCEPTION 'FAIL: the reason was lost'; END IF;

  -- A frozen and a blocked player: no application email, no setup reminder.
  IF has_function_privilege('anon', 'public.enqueue_onboarding_reminders()', 'execute') OR has_function_privilege('authenticated', 'public.enqueue_onboarding_reminders()', 'execute') THEN RAISE EXCEPTION 'FAIL: members can queue reminders'; END IF;
  UPDATE profiles SET frozen_minor_at = now() WHERE id = v_who[1];
  UPDATE profiles SET is_blocked = true WHERE id = v_who[2];
  UPDATE profiles SET is_blocked = false, frozen_minor_at = NULL WHERE id = v_who[3];
  UPDATE profiles SET onboarding_completed = false, is_test_account = false, created_at = now() - interval '2 days' WHERE id = ANY (v_who[1:3]);
  UPDATE profile_notifications SET emailed_at = now() WHERE emailed_at IS NULL;
  UPDATE profile_notifications SET emailed_at = NULL WHERE id = ANY (v_n[1:3]);
  DELETE FROM application_status_email_queue;
  DELETE FROM onboarding_reminder_queue WHERE recipient_id = ANY (v_who);
  PERFORM enqueue_application_status_emails();
  PERFORM enqueue_onboarding_reminders();
  IF (SELECT array_agg(recipient_id) FROM application_status_email_queue) IS DISTINCT FROM ARRAY[v_who[3]] THEN RAISE EXCEPTION 'FAIL: application email queued for a hidden account'; END IF;
  IF (SELECT array_agg(recipient_id) FROM onboarding_reminder_queue WHERE recipient_id = ANY (v_who[1:3])) IS DISTINCT FROM ARRAY[v_who[3]] THEN RAISE EXCEPTION 'FAIL: setup reminder queued for a hidden account'; END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'events_ip_hash_idx') THEN RAISE EXCEPTION 'FAIL: index missing'; END IF;
  RAISE NOTICE 'status email retry: all ok';
END $t$;
ROLLBACK;
