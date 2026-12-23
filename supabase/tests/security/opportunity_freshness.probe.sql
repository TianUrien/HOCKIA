-- Probe for 20261211100000_opportunity_freshness.sql: who is asked and when
-- (one question per publisher, oldest first), the day-6 reminder, the close
-- after 7 days, asking again 60 days after "Still open", the hidden-publisher
-- fence, and that nobody but the publisher can read or answer a question.
--
-- Run on STAGING only (fixture ids are the E2E accounts there), via the SQL
-- editor or MCP execute_sql, AFTER the migration. Nothing is kept: the block
-- ends by raising 'PROBE RESULTS', which rolls back the whole statement
-- (switch, fixtures, questions, notifications and any queued webhook requests).
--
-- One line per case:   PASS <case> → <detail>   |   FAIL <case> → <detail>
-- Every line must be PASS.
--
-- Identities are switched with SET LOCAL ROLE authenticated|anon +
-- request.jwt.claims, exactly like PostgREST does. "sys" steps run as the
-- database owner with no JWT. Time is moved by passing p_now to the job.

DO $probe$
DECLARE
  c_club   constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';  -- E2E club (publisher)
  c_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';  -- E2E player (someone else)
  t0 constant timestamptz := timezone('utc', now());
  o_a uuid; o_b uuid; o_c uuid;
  v_res jsonb; v_n int; v_txt text; v_ts timestamptz;
  v_out text := '';
  v_line text;
BEGIN
  -- ── fixtures (sys) ────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE profiles SET is_blocked = false, frozen_minor_at = NULL WHERE id = c_club;
  -- The job is global: every other staging opportunity and question is taken
  -- out of the way, so the counters below are this publisher's alone.
  DELETE FROM opportunity_freshness_prompts;
  UPDATE opportunities SET still_open_confirmed_at = t0 + interval '10 years'
   WHERE status = 'open';

  INSERT INTO opportunities (club_id, opportunity_type, title, location_city, location_country, status, start_date)
  VALUES (c_club, 'player', '[PROBE] start date passed', 'Dublin', 'Ireland', 'open', (t0 - interval '30 days')::date) RETURNING id INTO o_a;
  INSERT INTO opportunities (club_id, opportunity_type, title, location_city, location_country, status)
  VALUES (c_club, 'player', '[PROBE] posted 70 days ago', 'Dublin', 'Ireland', 'open') RETURNING id INTO o_b;
  INSERT INTO opportunities (club_id, opportunity_type, title, location_city, location_country, status)
  VALUES (c_club, 'player', '[PROBE] posted today', 'Dublin', 'Ireland', 'open') RETURNING id INTO o_c;
  UPDATE opportunities SET created_at = t0 - interval '100 days', published_at = t0 - interval '100 days' WHERE id = o_a;
  UPDATE opportunities SET created_at = t0 - interval '70 days',  published_at = t0 - interval '70 days'  WHERE id = o_b;
  UPDATE opportunities SET created_at = t0, published_at = t0 WHERE id = o_c;

  -- ── A · the switch ───────────────────────────────────────────────
  UPDATE application_response_settings SET freshness_enabled = false;
  v_res := run_opportunity_freshness(t0);
  SELECT count(*) INTO v_n FROM opportunity_freshness_prompts WHERE publisher_id = c_club;
  v_out := v_out || E'\n' || format('%s A1 switch off → the job does nothing (%s, questions=%s)',
    CASE WHEN (v_res->>'enabled') = 'false' AND v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_res, v_n);

  UPDATE application_response_settings SET freshness_enabled = true;

  -- ── B · asking ───────────────────────────────────────────────────
  v_res := run_opportunity_freshness(t0);
  SELECT count(*), max(reason) INTO v_n, v_txt FROM opportunity_freshness_prompts WHERE publisher_id = c_club;
  v_out := v_out || E'\n' || format('%s B1 one question for the publisher, the oldest opportunity, reason start_date (questions=%s, reason=%s, oldest=%s)',
    CASE WHEN v_n = 1 AND v_txt = 'start_date' AND EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_a) THEN 'PASS' ELSE 'FAIL' END,
    v_n, v_txt, EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_a));

  SELECT count(*) INTO v_n FROM profile_notifications
   WHERE recipient_profile_id = c_club AND source_entity_id = o_a AND kind::text = 'opportunity_still_open_prompt' AND cleared_at IS NULL;
  v_out := v_out || E'\n' || format('%s B2 the question is one notification to the publisher (%s)', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);

  v_res := run_opportunity_freshness(t0);
  SELECT count(*) INTO v_n FROM opportunity_freshness_prompts WHERE publisher_id = c_club;
  v_out := v_out || E'\n' || format('%s B3 a second run asks nothing new while one is pending (asked=%s, questions=%s)',
    CASE WHEN (v_res->>'asked') = '0' AND v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_res->>'asked', v_n);

  -- ── C · who can read and answer ──────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_player, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM opportunity_freshness_prompts;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || format('%s C1 another member reads no question (%s)', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM opportunity_freshness_prompts;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || format('%s C2 the publisher reads their own (%s)', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);

  BEGIN
    PERFORM set_config('request.jwt.claims', '', true);
    EXECUTE 'SET LOCAL ROLE anon';
    SELECT count(*) INTO v_n FROM opportunity_freshness_prompts;
    v_line := format('FAIL C3 anon read the table (%s)', v_n);
  EXCEPTION WHEN insufficient_privilege THEN
    v_line := 'PASS C3 anon cannot read the table (42501)';
  END;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || v_line;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    DELETE FROM opportunity_freshness_prompts WHERE opportunity_id = o_a;
    v_line := 'FAIL C4 the publisher deleted a question directly';
  EXCEPTION WHEN insufficient_privilege THEN
    v_line := 'PASS C4 the publisher cannot delete a question directly (42501)';
  END;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || v_line;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    UPDATE opportunity_freshness_prompts SET asked_at = now() WHERE opportunity_id = o_a;
    v_line := 'FAIL C5 the publisher moved the clock on a question';
  EXCEPTION WHEN insufficient_privilege THEN
    v_line := 'PASS C5 the publisher cannot move the clock on a question (42501)';
  END;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || v_line;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM run_opportunity_freshness();
    v_line := 'FAIL C6 a member ran the job';
  EXCEPTION WHEN insufficient_privilege THEN
    v_line := 'PASS C6 a member cannot run the job (42501)';
  END;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || v_line;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c_player, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM confirm_opportunity_still_open(o_a);
    v_line := 'FAIL C7 another member answered for the publisher';
  EXCEPTION WHEN others THEN
    v_line := format('%s C7 another member cannot answer (%s)', CASE WHEN SQLSTATE = 'P0002' THEN 'PASS' ELSE 'FAIL' END, SQLSTATE);
  END;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || v_line;

  BEGIN
    PERFORM set_config('request.jwt.claims', '', true);
    EXECUTE 'SET LOCAL ROLE anon';
    PERFORM confirm_opportunity_still_open(o_a);
    v_line := 'FAIL C8 anon answered';
  EXCEPTION WHEN insufficient_privilege THEN
    v_line := 'PASS C8 anon cannot answer (42501)';
  END;
  EXECUTE 'RESET ROLE';
  v_out := v_out || E'\n' || v_line;

  SELECT count(*) INTO v_n FROM opportunity_freshness_prompts WHERE opportunity_id = o_a;
  SELECT still_open_confirmed_at INTO v_ts FROM opportunities WHERE id = o_a;
  v_out := v_out || E'\n' || format('%s C9 after the refused attempts the question is still pending and unconfirmed (questions=%s, confirmed=%s)',
    CASE WHEN v_n = 1 AND v_ts IS NULL THEN 'PASS' ELSE 'FAIL' END, v_n, v_ts);

  -- ── D · "Still open" ─────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_club, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_ts := confirm_opportunity_still_open(o_a);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  SELECT count(*) INTO v_n FROM opportunity_freshness_prompts WHERE opportunity_id = o_a;
  v_out := v_out || E'\n' || format('%s D1 the publisher answers: confirmed time set (%s), question gone (%s), notification cleared (%s)',
    CASE WHEN v_ts IS NOT NULL AND v_n = 0
          AND (SELECT still_open_confirmed_at FROM opportunities WHERE id = o_a) IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM profile_notifications WHERE recipient_profile_id = c_club AND source_entity_id = o_a
                           AND kind::text = 'opportunity_still_open_prompt' AND cleared_at IS NULL)
         THEN 'PASS' ELSE 'FAIL' END,
    v_ts IS NOT NULL, v_n = 0,
    NOT EXISTS (SELECT 1 FROM profile_notifications WHERE recipient_profile_id = c_club AND source_entity_id = o_a
                 AND kind::text = 'opportunity_still_open_prompt' AND cleared_at IS NULL));

  -- ── E · the next one, the reminder, the close ────────────────────
  v_res := run_opportunity_freshness(t0);
  SELECT max(reason) INTO v_txt FROM opportunity_freshness_prompts WHERE opportunity_id = o_b;
  v_out := v_out || E'\n' || format('%s E1 the next oldest is asked, reason age (asked=%s, reason=%s)',
    CASE WHEN (v_res->>'asked') = '1' AND v_txt = 'age' THEN 'PASS' ELSE 'FAIL' END, v_res->>'asked', v_txt);

  v_res := run_opportunity_freshness(t0 + interval '5 days 23 hours');
  v_out := v_out || E'\n' || format('%s E2 before day 6 there is no reminder (%s)', CASE WHEN (v_res->>'reminded') = '0' THEN 'PASS' ELSE 'FAIL' END, v_res);

  v_res := run_opportunity_freshness(t0 + interval '6 days 1 minute');
  SELECT count(*) INTO v_n FROM profile_notifications
   WHERE recipient_profile_id = c_club AND source_entity_id = o_b AND kind::text = 'opportunity_still_open_last_call' AND cleared_at IS NULL;
  v_out := v_out || E'\n' || format('%s E3 day 6 → one reminder, nothing closed (%s, notifications=%s)',
    CASE WHEN (v_res->>'reminded') = '1' AND (v_res->>'closed') = '0' AND v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_res, v_n);

  v_res := run_opportunity_freshness(t0 + interval '6 days 2 minutes');
  v_out := v_out || E'\n' || format('%s E4 the reminder is sent once (%s)', CASE WHEN (v_res->>'reminded') = '0' THEN 'PASS' ELSE 'FAIL' END, v_res);

  v_res := run_opportunity_freshness(t0 + interval '7 days 1 minute');
  SELECT status::text || '/' || coalesce(closed_reason, 'NULL') || '/' || (auto_closed_at IS NOT NULL)::text INTO v_txt FROM opportunities WHERE id = o_b;
  SELECT count(*) INTO v_n FROM profile_notifications
   WHERE recipient_profile_id = c_club AND source_entity_id = o_b AND kind::text = 'opportunity_closed_unconfirmed' AND cleared_at IS NULL;
  v_out := v_out || E'\n' || format('%s E5 day 7 → closed as expired with the auto-close mark, one notice, the question and its two notifications gone (%s, %s, notices=%s, question left=%s, open prompts left=%s)',
    CASE WHEN (v_res->>'closed') = '1' AND v_txt = 'closed/expired/true' AND v_n = 1
          AND NOT EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_b)
          AND NOT EXISTS (SELECT 1 FROM profile_notifications WHERE recipient_profile_id = c_club AND source_entity_id = o_b
                           AND kind::text IN ('opportunity_still_open_prompt', 'opportunity_still_open_last_call') AND cleared_at IS NULL)
         THEN 'PASS' ELSE 'FAIL' END,
    v_res, v_txt, v_n,
    EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_b),
    (SELECT count(*) FROM profile_notifications WHERE recipient_profile_id = c_club AND source_entity_id = o_b
      AND kind::text IN ('opportunity_still_open_prompt', 'opportunity_still_open_last_call') AND cleared_at IS NULL));

  SELECT count(*) INTO v_n FROM opportunity_freshness_prompts WHERE publisher_id = c_club;
  v_out := v_out || E'\n' || format('%s E6 the confirmed one and the new one are not asked yet (questions=%s)', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);

  -- ── F · a reopen counts as confirmed ─────────────────────────────
  UPDATE opportunities SET status = 'open', closed_reason = NULL, auto_closed_at = NULL, closed_at = NULL WHERE id = o_b;
  SELECT still_open_confirmed_at INTO v_ts FROM opportunities WHERE id = o_b;
  v_res := run_opportunity_freshness(t0 + interval '8 days');
  v_out := v_out || E'\n' || format('%s F1 reopening sets the confirmed time (%s) and it is not asked the next day (asked=%s)',
    CASE WHEN v_ts IS NOT NULL AND (v_res->>'asked') = '0' THEN 'PASS' ELSE 'FAIL' END, v_ts IS NOT NULL, v_res->>'asked');
  UPDATE opportunities SET status = 'closed', closed_reason = 'withdrawn' WHERE id = o_b;

  -- ── G · asked again 60 days after "Still open" ───────────────────
  v_res := run_opportunity_freshness(t0 + interval '59 days');
  v_out := v_out || E'\n' || format('%s G1 59 days after the answer → not asked (%s)', CASE WHEN (v_res->>'asked') = '0' THEN 'PASS' ELSE 'FAIL' END, v_res->>'asked');
  v_res := run_opportunity_freshness(t0 + interval '60 days 1 hour');
  v_out := v_out || E'\n' || format('%s G2 60 days after the answer → asked again, and only that one (asked=%s, is the confirmed one=%s)',
    CASE WHEN (v_res->>'asked') = '1' AND EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_a) THEN 'PASS' ELSE 'FAIL' END,
    v_res->>'asked', EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_a));

  -- ── H · a hidden publisher ───────────────────────────────────────
  UPDATE profiles SET is_blocked = true WHERE id = c_club;
  v_res := run_opportunity_freshness(t0 + interval '66 days 2 hours');
  v_out := v_out || E'\n' || format('%s H1 a hidden publisher gets no reminder (%s)', CASE WHEN (v_res->>'reminded') = '0' THEN 'PASS' ELSE 'FAIL' END, v_res);
  v_res := run_opportunity_freshness(t0 + interval '67 days 2 hours');
  SELECT count(*) INTO v_n FROM profile_notifications
   WHERE recipient_profile_id = c_club AND source_entity_id = o_a AND kind::text = 'opportunity_closed_unconfirmed';
  v_out := v_out || E'\n' || format('%s H2 their unanswered question still closes the opportunity, with no notice (%s, status=%s, notices=%s)',
    CASE WHEN (v_res->>'closed') = '1' AND (SELECT status::text FROM opportunities WHERE id = o_a) = 'closed' AND v_n = 0 THEN 'PASS' ELSE 'FAIL' END,
    v_res, (SELECT status::text FROM opportunities WHERE id = o_a), v_n);
  v_res := run_opportunity_freshness(t0 + interval '200 days');
  v_out := v_out || E'\n' || format('%s H3 a hidden publisher is never asked (asked=%s)', CASE WHEN (v_res->>'asked') = '0' THEN 'PASS' ELSE 'FAIL' END, v_res->>'asked');
  UPDATE profiles SET is_blocked = false WHERE id = c_club;
  v_res := run_opportunity_freshness(t0 + interval '200 days');
  v_out := v_out || E'\n' || format('%s H4 once visible again they are asked (asked=%s)', CASE WHEN (v_res->>'asked') = '1' THEN 'PASS' ELSE 'FAIL' END, v_res->>'asked');

  -- ── I · the publisher closes it themselves ───────────────────────
  UPDATE opportunities SET status = 'closed', closed_reason = 'withdrawn' WHERE id = o_c;
  v_res := run_opportunity_freshness(t0 + interval '200 days 1 hour');
  SELECT count(*) INTO v_n FROM profile_notifications
   WHERE recipient_profile_id = c_club AND source_entity_id = o_c AND kind::text = 'opportunity_still_open_prompt' AND cleared_at IS NULL;
  v_out := v_out || E'\n' || format('%s I1 a question about an opportunity the publisher closed is dropped with its notification, and nothing is auto-closed (question left=%s, notifications=%s, %s, reason=%s)',
    CASE WHEN NOT EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_c) AND v_n = 0
          AND (v_res->>'closed') = '0' AND (SELECT closed_reason FROM opportunities WHERE id = o_c) = 'withdrawn'
         THEN 'PASS' ELSE 'FAIL' END,
    EXISTS (SELECT 1 FROM opportunity_freshness_prompts WHERE opportunity_id = o_c), v_n, v_res,
    (SELECT closed_reason FROM opportunities WHERE id = o_c));

  RAISE EXCEPTION 'PROBE RESULTS:%', v_out;
END
$probe$;
