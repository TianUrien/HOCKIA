-- Probe for 20261223100000_brand_waiting_unread: get_my_brand_results counts a
-- conversation as waiting only while its LAST message is from the other person
-- and unread, names the oldest one, and keeps the fences. Run via execute_sql on
-- staging as one statement; the final RAISE rolls everything back (the messages
-- it writes and the test-account flags it lifts). Uses the E2E brand's two
-- existing conversations.
-- Staging run 2026-12-23 (function created inside the same rolled-back statement,
-- before the migration was applied): A0, A0b, A1, A2, B, C, D, E, G1, G2, F all PASS.

DO $probe$
DECLARE
  c_owner constant uuid := 'b2f1cff7-f71b-44ec-8086-d5e22bed27fd';  -- E2E brand owner
  c_member constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48'; -- E2E player (no brand)
  v_c1 uuid; v_c2 uuid; v_o1 uuid; v_o2 uuid; v_n1 text; v_m1 uuid; v_m2 uuid;
  w jsonb; v_out text := '';
  v_t timestamptz := now();
BEGIN
  SELECT c.id, CASE WHEN c.participant_one_id = c_owner THEN c.participant_two_id ELSE c.participant_one_id END
    INTO v_c1, v_o1 FROM conversations c WHERE c_owner IN (c.participant_one_id, c.participant_two_id) ORDER BY c.id LIMIT 1;
  SELECT c.id, CASE WHEN c.participant_one_id = c_owner THEN c.participant_two_id ELSE c.participant_one_id END
    INTO v_c2, v_o2 FROM conversations c WHERE c_owner IN (c.participant_one_id, c.participant_two_id) AND c.id <> v_c1 ORDER BY c.id LIMIT 1;
  IF v_c1 IS NULL OR v_c2 IS NULL THEN RAISE EXCEPTION 'probe needs two conversations of the E2E brand'; END IF;
  -- The fence leaves test accounts out; lift it for the two partners (rolled back).
  UPDATE profiles SET is_test_account = false, is_blocked = false WHERE id IN (v_o1, v_o2);
  SELECT full_name INTO v_n1 FROM profiles WHERE id = v_o1;
  -- Start clean: everything the others wrote is read.
  UPDATE messages SET read_at = v_t WHERE conversation_id IN (v_c1, v_c2) AND sender_id <> c_owner AND read_at IS NULL;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_owner, 'role', 'authenticated')::text, true);

  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s A0 all read: count %s, no conversation', CASE WHEN (w->>'count')::int = 0 AND w->>'conversation_id' IS NULL THEN 'PASS' ELSE 'FAIL' END, w->>'count');

  -- A0b the old rule would still count these (the other person had the last word)
  INSERT INTO messages (conversation_id, sender_id, content, sent_at, read_at, idempotency_key) VALUES (v_c1, v_o1, 'probe read last word', v_t + interval '1 second', v_t, gen_random_uuid()::text);
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s A0b last word from the other, already read: count %s', CASE WHEN (w->>'count')::int = 0 THEN 'PASS' ELSE 'FAIL' END, w->>'count');

  -- A1 one unread last message
  INSERT INTO messages (conversation_id, sender_id, content, sent_at, idempotency_key) VALUES (v_c1, v_o1, 'probe unread 1', v_t + interval '2 seconds', gen_random_uuid()::text) RETURNING id INTO v_m1;
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s A1 one unread: count %s, conversation %s, name %s', CASE WHEN (w->>'count')::int = 1 AND (w->>'conversation_id')::uuid = v_c1 AND w->>'name' = v_n1 THEN 'PASS' ELSE 'FAIL' END, w->>'count', CASE WHEN (w->>'conversation_id')::uuid = v_c1 THEN 'first' ELSE 'other' END, CASE WHEN w->>'name' = v_n1 THEN 'matches' ELSE 'differs' END);

  -- A2 a second, newer one: count 2, the oldest stays named
  INSERT INTO messages (conversation_id, sender_id, content, sent_at, idempotency_key) VALUES (v_c2, v_o2, 'probe unread 2', v_t + interval '3 seconds', gen_random_uuid()::text) RETURNING id INTO v_m2;
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s A2 two unread: count %s, names the oldest %s, oldest_at is the first %s', CASE WHEN (w->>'count')::int = 2 AND (w->>'conversation_id')::uuid = v_c1 AND (w->>'oldest_at')::timestamptz = v_t + interval '2 seconds' THEN 'PASS' ELSE 'FAIL' END, w->>'count', (w->>'conversation_id')::uuid = v_c1, (w->>'oldest_at')::timestamptz = v_t + interval '2 seconds');

  -- B reading the first leaves the second
  UPDATE messages SET read_at = now() WHERE id = v_m1;
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s B first read: count %s, names the second %s', CASE WHEN (w->>'count')::int = 1 AND (w->>'conversation_id')::uuid = v_c2 THEN 'PASS' ELSE 'FAIL' END, w->>'count', (w->>'conversation_id')::uuid = v_c2);

  -- C an older unread row under a read last message does not bring it back
  INSERT INTO messages (conversation_id, sender_id, content, sent_at, idempotency_key) VALUES (v_c1, v_o1, 'probe old unread', v_t - interval '1 day', gen_random_uuid()::text);
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s C old unread row under a read last message: count %s', CASE WHEN (w->>'count')::int = 1 THEN 'PASS' ELSE 'FAIL' END, w->>'count');

  -- D the brand answers the second: nothing waits
  INSERT INTO messages (conversation_id, sender_id, content, sent_at, idempotency_key) VALUES (v_c2, c_owner, 'probe reply', v_t + interval '4 seconds', gen_random_uuid()::text);
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s D brand replied: count %s', CASE WHEN (w->>'count')::int = 0 THEN 'PASS' ELSE 'FAIL' END, w->>'count');

  -- E the person writes again: it returns
  INSERT INTO messages (conversation_id, sender_id, content, sent_at, idempotency_key) VALUES (v_c2, v_o2, 'probe again', v_t + interval '5 seconds', gen_random_uuid()::text);
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s E writes again: count %s', CASE WHEN (w->>'count')::int = 1 AND (w->>'conversation_id')::uuid = v_c2 THEN 'PASS' ELSE 'FAIL' END, w->>'count');

  -- G fences: a test account and a hidden profile are left out
  UPDATE profiles SET is_test_account = true WHERE id = v_o2;
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s G1 test account left out: count %s', CASE WHEN (w->>'count')::int = 0 THEN 'PASS' ELSE 'FAIL' END, w->>'count');
  UPDATE profiles SET is_test_account = false, is_blocked = true WHERE id = v_o2;
  w := public.get_my_brand_results(30) -> 'waiting';
  v_out := v_out || E'\n' || format('%s G2 hidden profile left out: count %s', CASE WHEN (w->>'count')::int = 0 THEN 'PASS' ELSE 'FAIL' END, w->>'count');

  -- F a member without a brand is refused
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_member, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.get_my_brand_results(30);
    v_out := v_out || E'\nFAIL F member without a brand was served';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\nPASS F member without a brand is refused';
  END;

  RAISE EXCEPTION 'PROBE RESULT (rolled back):%', v_out;
END
$probe$;
