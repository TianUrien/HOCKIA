-- Probe: the new admin portal's Hoy function (admin_get_today) and its base sets.
-- Run against staging after 20261225100000. Everything is rolled back.
--
-- Uses two existing staging test accounts, turned into non-test rows inside
-- the transaction only: club 38965930 (publisher) and player 48111dbd.
-- Expected in the final message:
--   admin read ok, six blocks present
--   member refused, signed out refused, base sets refused to members
--   automatic expiry counted as answer=false
--   club decision counted as answer=true
--   club message counted as answer=true
--   applicant withdrawing counted as answer=false
BEGIN;
DO $t$
DECLARE
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  r text := ''; j jsonb; a uuid; conv uuid; ok boolean;
BEGIN
  UPDATE profiles SET is_test_account = false WHERE id IN (v_club, v_player);
  SELECT x.id INTO a FROM opportunity_applications x JOIN opportunities o ON o.id = x.opportunity_id
   WHERE o.club_id = v_club AND x.applicant_id = v_player LIMIT 1;
  IF a IS NULL THEN RAISE EXCEPTION 'PROBE needs one application from the test player to the test club'; END IF;
  DELETE FROM application_status_history WHERE application_id = a;
  DELETE FROM messages m USING conversations c WHERE m.conversation_id = c.id
    AND ((c.participant_one_id = v_club AND c.participant_two_id = v_player) OR (c.participant_one_id = v_player AND c.participant_two_id = v_club));

  -- 1. An automatic expiry, even with an actor recorded, is not an answer.
  INSERT INTO application_status_history (application_id, old_status, new_status, changed_by, changed_via) VALUES (a, 'pending', 'no_response', v_club, 'auto_expiry');
  SELECT answered_at IS NOT NULL INTO ok FROM admin_base_applications() WHERE id = a;
  r := r || 'automatic expiry counted as answer=' || ok || '; ';
  -- 2. The applicant withdrawing is not an answer.
  INSERT INTO application_status_history (application_id, old_status, new_status, changed_by) VALUES (a, 'pending', 'withdrawn', v_player);
  SELECT answered_at IS NOT NULL INTO ok FROM admin_base_applications() WHERE id = a;
  r := r || 'applicant withdrawing counted as answer=' || ok || '; ';
  -- 3. A decision by the club is.
  INSERT INTO application_status_history (application_id, old_status, new_status, changed_by) VALUES (a, 'pending', 'shortlisted', v_club);
  SELECT answered_at IS NOT NULL INTO ok FROM admin_base_applications() WHERE id = a;
  r := r || 'club decision counted as answer=' || ok || '; ';
  -- 4. So is a message from the club after the application.
  DELETE FROM application_status_history WHERE application_id = a;
  SELECT c.id INTO conv FROM conversations c WHERE (c.participant_one_id = v_club AND c.participant_two_id = v_player) OR (c.participant_one_id = v_player AND c.participant_two_id = v_club) LIMIT 1;
  IF conv IS NOT NULL THEN
    INSERT INTO messages (conversation_id, sender_id, content, sent_at) VALUES (conv, v_club, 'probe', now());
    SELECT answered_at IS NOT NULL INTO ok FROM admin_base_applications() WHERE id = a;
    r := r || 'club message counted as answer=' || ok || '; ';
  ELSE
    r := r || 'club message: no conversation between the two test accounts, not checked; ';
  END IF;

  -- Who may read.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  SET LOCAL ROLE authenticated;
  j := public.admin_get_today();
  RESET ROLE;
  r := r || 'admin read ok, blocks present=' || (SELECT count(*) FROM jsonb_each(j) e WHERE e.key IN ('attention','answers','signings','return','growth','numbers') AND e.value <> 'null'::jsonb) || '; ';
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  BEGIN SET LOCAL ROLE authenticated; PERFORM public.admin_get_today(); RESET ROLE; r := r || 'member ACCEPTED (FAIL); ';
  EXCEPTION WHEN OTHERS THEN RESET ROLE; r := r || 'member refused; '; END;
  BEGIN SET LOCAL ROLE authenticated; PERFORM count(*) FROM public.admin_base_members(); RESET ROLE; r := r || 'base members readable by member (FAIL); ';
  EXCEPTION WHEN OTHERS THEN RESET ROLE; r := r || 'base members refused; '; END;
  BEGIN SET LOCAL ROLE authenticated; PERFORM count(*) FROM public.admin_base_applications(); RESET ROLE; r := r || 'base applications readable by member (FAIL); ';
  EXCEPTION WHEN OTHERS THEN RESET ROLE; r := r || 'base applications refused; '; END;
  BEGIN SET LOCAL ROLE anon; PERFORM public.admin_get_today(); RESET ROLE; r := r || 'signed out ACCEPTED (FAIL); ';
  EXCEPTION WHEN OTHERS THEN RESET ROLE; r := r || 'signed out refused; '; END;
  RAISE EXCEPTION 'PROOF (rolled back): %', r;
END $t$;
