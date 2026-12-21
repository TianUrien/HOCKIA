-- Probe for 20261221100000: presence stores one row per member and no statistics,
-- nobody reads it through the API, and the unread-message email respects it.
-- Run on STAGING only (fixture ids are the E2E accounts there) via execute_sql.
-- Everything happens in one transaction that the final RAISE rolls back.

DO $probe$
DECLARE
  c_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';  -- E2E player
  v_n int; v_before int; v_daily text; v_out text := '';
BEGIN
  SELECT count(*) INTO v_before FROM user_engagement_heartbeats WHERE user_id = c_player;
  SELECT coalesce(string_agg(d::text, ',' ORDER BY d.date), '') INTO v_daily FROM user_engagement_daily d WHERE user_id = c_player;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_player, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM record_presence();
  PERFORM record_presence();
  BEGIN
    SELECT count(*) INTO v_n FROM message_presence;
    v_out := v_out || E'\nFAIL A1 a member can read message_presence';
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || E'\nPASS A1 a member cannot read message_presence';
  END;
  BEGIN
    INSERT INTO message_presence (user_id, last_seen_at) VALUES (c_player, now()) ON CONFLICT DO NOTHING;
    v_out := v_out || E'\nFAIL A1b a member can write message_presence directly';
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || E'\nPASS A1b a member cannot write message_presence directly';
  END;
  EXECUTE 'RESET ROLE';

  SELECT count(*) INTO v_n FROM message_presence WHERE user_id = c_player AND last_seen_at > now() - interval '1 minute';
  v_out := v_out || E'\n' || format('%s A2 two calls leave one row: %s', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);

  SELECT count(*) INTO v_n FROM user_engagement_heartbeats WHERE user_id = c_player;
  v_out := v_out || E'\n' || format('%s A3 no statistics stored', CASE WHEN v_n = v_before AND v_daily =
    (SELECT coalesce(string_agg(d::text, ',' ORDER BY d.date), '') FROM user_engagement_daily d WHERE user_id = c_player) THEN 'PASS' ELSE 'FAIL' END);

  PERFORM set_config('request.jwt.claims', '', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM record_presence();
    v_out := v_out || E'\nFAIL B1 a visitor can call record_presence';
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || E'\nPASS B1 a visitor cannot call record_presence';
  END;
  EXECUTE 'RESET ROLE';

  -- The email rule, for this member only: everyone else is out of reach here.
  UPDATE profile_notifications SET emailed_at = now() WHERE kind = 'message_received' AND emailed_at IS NULL;
  UPDATE profiles SET is_test_account = false, notify_messages = true, last_message_email_at = NULL WHERE id = c_player;
  DELETE FROM user_engagement_daily WHERE user_id = c_player;
  UPDATE profile_notifications SET emailed_at = NULL, read_at = NULL, cleared_at = NULL
   WHERE id = (SELECT id FROM profile_notifications WHERE recipient_profile_id = c_player AND kind = 'message_received' LIMIT 1);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN
    v_out := v_out || E'\nFAIL C0 the E2E player has no message notice to test with';
  ELSE
    PERFORM enqueue_message_digests();
    SELECT count(*) INTO v_n FROM profile_notifications WHERE recipient_profile_id = c_player AND kind = 'message_received' AND emailed_at IS NULL;
    v_out := v_out || E'\n' || format('%s C1 here now: no email', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END);
    UPDATE message_presence SET last_seen_at = now() - interval '6 minutes' WHERE user_id = c_player;
    PERFORM enqueue_message_digests();
    SELECT count(*) INTO v_n FROM profile_notifications WHERE recipient_profile_id = c_player AND kind = 'message_received' AND emailed_at IS NULL;
    v_out := v_out || E'\n' || format('%s C2 gone for 6 minutes: email queued', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END);
  END IF;

  UPDATE message_presence SET last_seen_at = now() - interval '61 minutes' WHERE user_id = c_player;
  PERFORM enqueue_message_digests();
  SELECT count(*) INTO v_n FROM message_presence WHERE user_id = c_player;
  v_out := v_out || E'\n' || format('%s D1 an hour later the note is gone: %s row(s)', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);

  RAISE EXCEPTION 'PROBE (rolled back)%', v_out;
END $probe$;
