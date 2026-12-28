-- Probe: the new admin portal's Seguridad functions (20261225120000).
-- Run against staging after the migration. Everything is rolled back.
--
-- Expected in the final message:
--   anon cannot execute the page; members cannot execute the base set
--   member refused: safety, list, act, mark, detail
--   safety read with no null block
--   two member blocks -> the account is yellow, with reasons and no names of blockers
--   a daily limit after the first week counts in yellow_limit
--   marked "not spam" -> gone from the list; a 1-letter note is refused
--   close a report -> dismissed, note kept; a second decision is refused
--   block from a report -> report resolved, account blocked with the reason
--   after a mark: the same message does not return, a new harassment block does
--   a frozen minor and a block by a test account are left out
--   "not spam" clears the stored sample; no reason text in the log
--   shared devices read; a post report shows an excerpt and can be hidden once
--   audit: open_report, open_watch_accounts, mark_watch_account, resolve_report, block_user, takedown_content, copy_safety_totals
BEGIN;
DO $t$
DECLARE
  out text := '';
  v_admin uuid; v_u uuid; v_b1 uuid; v_b2 uuid; v_b3 uuid; v_rep uuid; v_rep2 uuid; v_post uuid;
  s jsonb; w jsonb; d jsonb; t0 timestamptz; ms numeric;
BEGIN
  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT p.id INTO v_u FROM profiles p WHERE NOT coalesce(p.is_test_account,false) AND NOT coalesce(p.is_blocked,false) AND p.id <> v_admin AND p.created_at < now() - interval '10 days' ORDER BY p.created_at LIMIT 1;
  SELECT p.id INTO v_b1 FROM profiles p WHERE p.id NOT IN (v_u, v_admin) ORDER BY p.created_at LIMIT 1;
  SELECT p.id INTO v_b2 FROM profiles p WHERE p.id NOT IN (v_u, v_admin, v_b1) ORDER BY p.created_at LIMIT 1;
  SELECT p.id INTO v_b3 FROM profiles p WHERE p.id NOT IN (v_u, v_admin, v_b1, v_b2) ORDER BY p.created_at LIMIT 1;
  UPDATE profiles SET is_test_account = false WHERE id IN (v_b1, v_b2);
  UPDATE profiles SET is_test_account = true WHERE id = v_b3;
  out := out || format('admin:%s user:%s | ', v_admin IS NOT NULL, v_u IS NOT NULL);
  out := out || format('anon exec safety:%s base(auth):%s place(auth):%s | ',
    has_function_privilege('anon','public.admin_get_safety()','execute'),
    has_function_privilege('authenticated','public.admin_base_watch_accounts()','execute'),
    has_function_privilege('authenticated','public.admin_report_place(text,text)','execute'));
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated', 'app_metadata', json_build_object())::text, true);
  BEGIN PERFORM admin_get_safety(); out := out || 'MEMBER READ SAFETY!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'member refused safety | '; END;
  BEGIN PERFORM admin_get_watch_accounts(); out := out || 'MEMBER READ LIST!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'member refused list | '; END;
  BEGIN PERFORM admin_act_on_report(gen_random_uuid(), 'close', 'abc'); out := out || 'MEMBER ACTED!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'member refused act | '; END;
  BEGIN PERFORM admin_mark_watch_account(v_u, 'not_spam', 'abc'); out := out || 'MEMBER MARKED!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'member refused mark | '; END;
  BEGIN PERFORM admin_get_report_detail(gen_random_uuid()); out := out || 'MEMBER READ DETAIL!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'member refused detail | '; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  t0 := clock_timestamp(); s := admin_get_safety(); ms := extract(milliseconds FROM clock_timestamp() - t0);
  out := out || format('safety %sms nulls:[%s] | watch:%s | ', round(ms), (SELECT string_agg(k, ',') FROM jsonb_object_keys(s) k WHERE (s->k) = 'null'::jsonb), (s->'watch'));
  BEGIN
    t0 := clock_timestamp(); d := admin_get_shared_devices(); ms := extract(milliseconds FROM clock_timestamp() - t0);
    out := out || format('shared devices %sms %s | terms version %s | ', round(ms), d, admin_current_terms_version());
  EXCEPTION WHEN OTHERS THEN out := out || 'SHARED FAILED: ' || left(SQLERRM, 120) || ' | ';
  END;
  out := out || format('pending:%s first:%s | places:%s | totals:%s | controls:%s | legal:%s | blocks:%s | spam:%s | ', (s->'reports'->'pending'), ((s->'reports'->'rows'->0) - 'id'), (s->'places'), (s->'totals'), (s->'controls'), (s->'legal'), (s->'blocks'), ((s->'spam') - 'blocks'));
  BEGIN
    INSERT INTO user_blocks (blocker_id, blocked_id, reason) VALUES (v_b3, v_u, 'spam');
    out := out || format('one block by a test account listed:%s | ', EXISTS (SELECT 1 FROM admin_base_watch_accounts() x WHERE x.user_id = v_u));
    INSERT INTO user_blocks (blocker_id, blocked_id, reason) VALUES (v_b1, v_u, 'no_contact'), (v_b2, v_u, NULL);
    w := admin_get_watch_accounts();
    out := out || format('after 2 blocks: %s | ', (SELECT ((x - 'name') - 'profile_id') - 'joined_at' FROM jsonb_array_elements(w->'rows') x WHERE x->>'profile_id' = v_u::text));
  EXCEPTION WHEN OTHERS THEN out := out || 'BLOCK STEP FAILED: ' || left(SQLERRM, 120) || ' | ';
  END;
  BEGIN
    INSERT INTO spam_signals (user_id, kind, signal_key, refusal_count, first_seen_at, last_seen_at) VALUES (v_u, 'daily_limit', 'proof', 3, now(), now());
    INSERT INTO spam_signals (user_id, kind, signal_key, identical_count, sample_text, first_seen_at, last_seen_at) VALUES (v_u, 'repeated_first_message', 'proof2', 6, 'texto de muestra', now(), now());
    s := admin_get_safety();
    out := out || format('watch now:%s spam:%s | ', (s->'watch'), ((s->'spam') - 'blocks'));
  EXCEPTION WHEN OTHERS THEN out := out || 'SIGNAL STEP FAILED: ' || left(SQLERRM, 120) || ' | ';
  END;
  BEGIN
    PERFORM admin_mark_watch_account(v_u, 'not_spam', 'Prueba de ingeniería');
    out := out || format('after not_spam still listed:%s samples left:%s log has note:%s | ', EXISTS (SELECT 1 FROM admin_base_watch_accounts() x WHERE x.user_id = v_u),
      (SELECT count(*) FROM spam_signals WHERE user_id = v_u AND sample_text IS NOT NULL),
      (SELECT bool_or(a.metadata ? 'note') FROM admin_audit_logs a WHERE a.action = 'mark_watch_account' AND a.target_id = v_u));
    -- the same repeated message, seen again later, does not bring the account back
    UPDATE spam_signals SET last_seen_at = clock_timestamp() + interval '1 hour', identical_count = 9 WHERE user_id = v_u AND kind = 'repeated_first_message';
    out := out || format('same message again listed:%s | ', EXISTS (SELECT 1 FROM admin_base_watch_accounts() x WHERE x.user_id = v_u));
    -- a new harsh block after the mark does
    INSERT INTO user_blocks (blocker_id, blocked_id, reason, created_at) VALUES ((SELECT p.id FROM profiles p WHERE p.id NOT IN (v_u, v_admin, v_b1, v_b2, v_b3) AND NOT coalesce(p.is_test_account,false) LIMIT 1), v_u, 'harassment', clock_timestamp() + interval '2 hours');
    out := out || format('new harassment block -> %s | ', (SELECT x.tier || ' harsh=' || x.harsh_blocks || ' by=' || x.blocked_by FROM admin_base_watch_accounts() x WHERE x.user_id = v_u));
    UPDATE profiles SET frozen_minor_at = now() WHERE id = v_u;
    out := out || format('frozen for age listed:%s | ', EXISTS (SELECT 1 FROM admin_base_watch_accounts() x WHERE x.user_id = v_u));
    UPDATE profiles SET frozen_minor_at = NULL WHERE id = v_u;
  EXCEPTION WHEN OTHERS THEN out := out || 'MARK STEP FAILED: ' || left(SQLERRM, 120) || ' | ';
  END;
  BEGIN PERFORM admin_mark_watch_account(v_u, 'not_spam', ' a '); out := out || 'SHORT NOTE ACCEPTED!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'short note refused | '; END;
  SELECT r.id INTO v_rep FROM user_reports r WHERE r.status = 'pending' ORDER BY r.created_at LIMIT 1;
  IF v_rep IS NOT NULL THEN
    BEGIN
      d := admin_get_report_detail(v_rep);
      out := out || format('detail keys:%s place:%s can_block:%s can_takedown:%s | ', (SELECT count(*) FROM jsonb_object_keys(d)), d->>'place', d->>'can_block', d->>'can_takedown');
    EXCEPTION WHEN OTHERS THEN out := out || 'DETAIL FAILED: ' || left(SQLERRM, 120) || ' | ';
    END;
    BEGIN PERFORM admin_act_on_report(v_rep, 'close', ' '); out := out || 'EMPTY REASON ACCEPTED!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'empty reason refused | '; END;
    BEGIN
      PERFORM admin_act_on_report(v_rep, 'close', 'Sin motivo para actuar');
      out := out || format('closed -> %s log note:%s | ', (SELECT r.status || ' note=' || r.admin_note || ' reviewed=' || (r.reviewed_at IS NOT NULL) FROM user_reports r WHERE r.id = v_rep),
        (SELECT a.metadata->>'admin_note' FROM admin_audit_logs a WHERE a.action = 'resolve_report' AND a.target_id = v_rep ORDER BY a.created_at DESC LIMIT 1));
    EXCEPTION WHEN OTHERS THEN out := out || 'CLOSE FAILED: ' || left(SQLERRM, 120) || ' | ';
    END;
    BEGIN PERFORM admin_act_on_report(v_rep, 'close', 'otra vez'); out := out || 'SECOND DECISION ACCEPTED!! | '; EXCEPTION WHEN OTHERS THEN out := out || 'second refused | '; END;
  ELSE out := out || 'no pending report | ';
  END IF;
  SELECT r.id INTO v_rep2 FROM user_reports r JOIN profiles p ON p.id = r.target_id WHERE r.status = 'pending' AND NOT coalesce(p.is_blocked,false) AND r.target_id <> v_admin ORDER BY r.created_at LIMIT 1;
  IF v_rep2 IS NOT NULL THEN
    BEGIN
      PERFORM admin_act_on_report(v_rep2, 'block', 'Prueba de bloqueo');
      out := out || format('block -> report %s, target blocked:%s reason:%s | ', (SELECT status FROM user_reports WHERE id = v_rep2),
        (SELECT p.is_blocked FROM user_reports r JOIN profiles p ON p.id = r.target_id WHERE r.id = v_rep2),
        (SELECT p.blocked_reason FROM user_reports r JOIN profiles p ON p.id = r.target_id WHERE r.id = v_rep2));
    EXCEPTION WHEN OTHERS THEN out := out || 'BLOCK ACTION FAILED: ' || left(SQLERRM, 120) || ' | ';
    END;
  ELSE out := out || 'no report to block | ';
  END IF;
  -- a report about a post: an excerpt and where it sits, and it can be hidden
  SELECT r.id INTO v_post FROM user_reports r WHERE r.status = 'pending' AND r.content_type = 'post' AND r.content_id IS NOT NULL LIMIT 1;
  IF v_post IS NOT NULL THEN
    BEGIN
      d := admin_get_report_detail(v_post);
      out := out || format('post report content keys:%s can_takedown:%s | ', (SELECT string_agg(k, ',') FROM jsonb_object_keys(d->'content') k), d->>'can_takedown');
      PERFORM admin_act_on_report(v_post, 'takedown', 'Prueba de bajar contenido');
      d := admin_get_report_detail(v_post);
      out := out || format('after takedown: status %s hidden:%s can_takedown:%s log note:%s | ', d->>'status', d->'content'->>'hidden', d->>'can_takedown',
        (SELECT a.metadata->>'admin_note' FROM admin_audit_logs a WHERE a.action = 'takedown_content' ORDER BY a.created_at DESC LIMIT 1));
    EXCEPTION WHEN OTHERS THEN out := out || 'POST REPORT FAILED: ' || left(SQLERRM, 120) || ' | ';
    END;
  ELSE out := out || 'no pending post report | ';
  END IF;
  PERFORM admin_log_safety_copy();
  out := out || format('audit: %s', (SELECT string_agg(a.action || ' x' || a.n, ', ') FROM (SELECT action, count(*) n FROM admin_audit_logs WHERE created_at >= now() - interval '1 minute' GROUP BY 1) a));
  RAISE EXCEPTION 'PROOF (rolled back): %', out;
END $t$;
