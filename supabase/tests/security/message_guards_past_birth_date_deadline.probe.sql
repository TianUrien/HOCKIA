-- Probe for 20261224120000, message guards: the three triggers on messages
-- and conversations (_guard_client_message_sender, enforce_message_not_blocked,
-- _guard_client_conversation_start) with an account past the birth date
-- deadline. Run on STAGING only via execute_sql, as one statement batch.
-- Inserts are made as the member (request.jwt.claims + SET LOCAL ROLE), so
-- RLS and every trigger fire. One transaction, rolled back by the final RAISE.
--
-- Expected:
--   0 setup  guard triggers enabled=3, no chat yet between the new-chat pairs
--   A1 A2 sent, A3 started                    two normal members
--   B1 REFUSED "This user is not available for messaging right now."
--   B2 REFUSED "You can't send messages right now." [sender_unavailable]
--   B3 REFUSED "You can't start conversations right now." [sender_unavailable]
--   B4 REFUSED "This user is not available for messaging right now."
--   C1 C2 sent                                still inside the 14 days
--   D1 D2 sent                                the date was given

BEGIN;
CREATE TEMP TABLE proof_r (k text, v text) ON COMMIT DROP;
GRANT ALL ON proof_r TO anon, authenticated;
CREATE FUNCTION pg_temp.try_msg(p_tag text, p_sender uuid, p_conv uuid) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE msg text; det text;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_sender, 'role', 'authenticated')::text, true);
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    INSERT INTO public.messages (conversation_id, sender_id, content) VALUES (p_conv, p_sender, 'probe ' || p_tag);
    EXECUTE 'RESET ROLE';
    INSERT INTO proof_r VALUES (p_tag, 'sent');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, det = PG_EXCEPTION_DETAIL;
    EXECUTE 'RESET ROLE';
    INSERT INTO proof_r VALUES (p_tag, 'REFUSED: ' || left(msg, 90) || coalesce(' [' || nullif(det, '') || ']', ''));
  END;
  PERFORM set_config('request.jwt.claims', '', true);
END $f$;
CREATE FUNCTION pg_temp.try_conv(p_tag text, p_starter uuid, p_with uuid) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE msg text; det text;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_starter, 'role', 'authenticated')::text, true);
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    INSERT INTO public.conversations (participant_one_id, participant_two_id) VALUES (p_starter, p_with);
    EXECUTE 'RESET ROLE';
    INSERT INTO proof_r VALUES (p_tag, 'started');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, det = PG_EXCEPTION_DETAIL;
    EXECUTE 'RESET ROLE';
    INSERT INTO proof_r VALUES (p_tag, 'REFUSED: ' || left(msg, 90) || coalesce(' [' || nullif(det, '') || ']', ''));
  END;
  PERFORM set_config('request.jwt.claims', '', true);
END $f$;

DO $probe$
DECLARE
  c_guards constant text[] := ARRAY['_guard_client_conversation_start','_guard_client_message_sender','enforce_message_not_blocked'];
  s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade';      -- staging: Signup Player (the subject)
  other constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';  -- staging: E2E Test Assistant
  third constant uuid := '82f1c397-1d74-48f7-92c1-d20050e5d8cf';  -- staging: Signup Coach
  v_conv uuid := gen_random_uuid(); res text; n int;
BEGIN
  SELECT count(*) INTO n FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE p.proname = ANY (c_guards) AND NOT t.tgisinternal AND t.tgenabled <> 'D';
  INSERT INTO proof_r VALUES ('0 setup', 'guard triggers enabled=' || n);
  SELECT count(*) INTO n FROM public.conversations c WHERE (c.participant_one_id, c.participant_two_id) IN ((s, third), (third, s), (other, third), (third, other));
  INSERT INTO proof_r VALUES ('0 setup', 'chats that already exist between the new-chat pairs=' || n);

  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET date_of_birth = DATE '1995-05-05', dob_required_since = NULL, is_test_account = false, onboarding_completed = true, is_blocked = false, frozen_minor_at = NULL WHERE id IN (s, other, third);
  INSERT INTO public.conversations (id, participant_one_id, participant_two_id, last_message_at) VALUES (v_conv, least(s, other), greatest(s, other), now());
  SET LOCAL session_replication_role = origin;

  PERFORM pg_temp.try_msg('A1 normal: member to subject, existing chat', other, v_conv);
  PERFORM pg_temp.try_msg('A2 normal: subject to member, existing chat', s, v_conv);
  PERFORM pg_temp.try_conv('A3 normal: member starts a new chat with a third member', other, third);

  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET date_of_birth = NULL, dob_required_since = now() - interval '15 days' WHERE id = s;
  SET LOCAL session_replication_role = origin;
  PERFORM pg_temp.try_msg('B1 day 15: member to subject, existing chat', other, v_conv);
  PERFORM pg_temp.try_msg('B2 day 15: subject own message, existing chat', s, v_conv);
  PERFORM pg_temp.try_conv('B3 day 15: subject starts a new chat', s, third);
  PERFORM pg_temp.try_conv('B4 day 15: a member starts a new chat with the subject', third, s);

  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET dob_required_since = now() - interval '13 days' WHERE id = s;
  SET LOCAL session_replication_role = origin;
  PERFORM pg_temp.try_msg('C1 day 13: member to subject, existing chat', other, v_conv);
  PERFORM pg_temp.try_msg('C2 day 13: subject to member, existing chat', s, v_conv);

  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET dob_required_since = now() - interval '15 days' WHERE id = s;
  SET LOCAL session_replication_role = origin;
  UPDATE public.profiles SET date_of_birth = DATE '1995-05-05', dob_required_since = NULL WHERE id = s;
  PERFORM pg_temp.try_msg('D1 date given: member to subject', other, v_conv);
  PERFORM pg_temp.try_msg('D2 date given: subject to member', s, v_conv);

  SELECT string_agg(k || ' => ' || v, ' | ' ORDER BY k, v) INTO res FROM proof_r;
  RAISE EXCEPTION 'PROBE RESULTS: %', res;
END
$probe$;
