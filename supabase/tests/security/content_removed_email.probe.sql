-- Probe: the author is told when content comes down as "not illegal, breaks our
-- rules" (20261230100000). Run against staging after the migration. Rolled
-- back; no email leaves. Expected: every line ends in "ok".
BEGIN;
DO $t$
DECLARE
  o text := ''; v_admin uuid; v_player uuid; h uuid; v_photo uuid; n file_hold_notices; j jsonb; fn text; b uuid; v_was text; r text;
  v_today date := (now() AT TIME ZONE 'utc')::date;
  v_url constant text := 'https://ivjkdaylalhsteyyclvl.supabase.co/storage/v1/object/public/';
  ok constant jsonb := '{"reason":"offensive"}'; bad text;
BEGIN
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'file\_hold%' LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: % can be run by members', fn; END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'file_hold_notices', 'select') OR has_table_privilege('service_role', 'file_hold_notices', 'select') THEN RAISE EXCEPTION 'FAIL: grants'; END IF;
  o := o || E'\nclosed to members ok';

  SELECT x.id INTO v_admin FROM auth.users x WHERE (x.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT p.id INTO v_player FROM profiles p WHERE p.role = 'player' AND p.id <> v_admin AND NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM account_block_notices a WHERE a.profile_id = p.id AND a.lifted_at IS NULL) LIMIT 1;
  UPDATE profiles SET ui_language = 'es' WHERE id = v_player;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('gallery', v_player || '/probe-n.jpg');
  INSERT INTO gallery_photos (user_id, photo_url, order_index) VALUES (v_player, v_url || 'gallery/' || v_player || '/probe-n.jpg', 9) RETURNING id INTO v_photo;
  h := (file_hold_start(v_admin, NULL, 'gallery_photo', v_photo)->>'id')::uuid;
  UPDATE storage.objects SET bucket_id = 'held-files', name = h || '/' || (SELECT id FROM file_hold_files WHERE hold_id = h) WHERE bucket_id = 'gallery' AND name = v_player || '/probe-n.jpg';
  PERFORM file_hold_finish(h);

  -- 1. no reason, or a bad one: refused, and nothing came down
  FOREACH bad IN ARRAY ARRAY['null', '{}', '{"reason":"spam"}', '{"reason":"other"}', '{"reason":"other","text":"Es de otra persona."}', '{"reason":"hate","section":4}', '{"reason":"other","text":"Es de otra persona.","section":9}',
                             '{"reason":"hate","later":"later"}', '{"reason":"hate","later":"risk"}', '{"reason":"hate","later":"authority_silence"}'] LOOP
    BEGIN PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => nullif(bad::jsonb, 'null'::jsonb)); RAISE EXCEPTION 'FAIL: accepted %', bad;
    EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM gallery_photos WHERE id = v_photo) OR (SELECT state FROM file_holds WHERE id = h) <> 'held' THEN RAISE EXCEPTION 'FAIL: a refused decision took it down'; END IF;
  o := o || E'\nno reason, no decision ok';

  -- 2. decided: to be sent, not deleted before it leaves; sent: 30 days
  j := file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok);
  IF j->'notice'->>'state' <> 'pending' OR j->>'author_language' <> 'es' OR file_hold_notices_waiting() <> ARRAY[h] THEN RAISE EXCEPTION 'FAIL: %', j; END IF;
  UPDATE file_holds SET delete_on = v_today WHERE id = h;
  IF file_holds_due() <> '[]'::jsonb THEN RAISE EXCEPTION 'FAIL: deleted before its author was told'; END IF;
  j := file_hold_notice_claim(h);
  IF (j->>'delete_on')::date <> v_today + 30 OR j->>'content' <> 'photo' OR (j->>'terms_section')::int <> 4 OR j->>'language' <> 'es' OR (j->>'with_account')::boolean THEN RAISE EXCEPTION 'FAIL: claim %', j; END IF;
  IF file_hold_notice_claim(h) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: taken twice'; END IF;
  BEGIN PERFORM file_hold_undo(h, v_admin, NULL); RAISE EXCEPTION 'FAIL: undone while the email leaves';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  r := file_hold_notice_finish((j->>'notice_id')::uuid, true, NULL, NULL, 'probe-1');
  IF r <> 'sent' OR file_hold_notice_claim(h) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: sent'; END IF;
  UPDATE file_holds SET delete_on = v_today WHERE id = h;
  IF jsonb_array_length(file_holds_due()) <> 1 THEN RAISE EXCEPTION 'FAIL: not due once told'; END IF;
  UPDATE file_holds SET state = 'waiting', delete_on = v_today + 30 WHERE id = h;
  o := o || E'\nsent, and only then the days ok';

  -- One statement does not see what a function in it changed: the answer first, then the look.
  -- 3. it bounced: for a while, sent again with a new date; for good, written down and in Activity
  r := file_hold_notice_bounced('probe-1', false, now());
  IF r IS NOT NULL OR file_hold_notices_waiting() <> ARRAY[h] THEN RAISE EXCEPTION 'FAIL: temporary bounce'; END IF;
  UPDATE file_holds SET delete_on = v_today + 27 WHERE id = h;
  j := file_hold_notice_claim(h);
  IF (j->>'delete_on')::date <> v_today + 30 THEN RAISE EXCEPTION 'FAIL: the days count from the email: %', j; END IF;
  PERFORM file_hold_notice_finish((j->>'notice_id')::uuid, true, NULL, NULL, 'probe-2');
  r := file_hold_notice_bounced('probe-2', true, now());
  IF r IS DISTINCT FROM j->>'notice_id' OR (SELECT delete_on FROM file_holds WHERE id = h) <> v_today + 30 THEN RAISE EXCEPTION 'FAIL: refused for good'; END IF;
  r := file_hold_notice_in_app((j->>'notice_id')::uuid, 'probe', 'probe');
  IF r <> 'true' OR NOT EXISTS (SELECT 1 FROM profile_notifications WHERE recipient_profile_id = v_player AND source_entity_id = (j->>'notice_id')::uuid AND kind = 'system_announcement') THEN RAISE EXCEPTION 'FAIL: Activity'; END IF;
  o := o || E'\nbounces ok';

  -- 4. undo withdraws it; a new decision writes again
  PERFORM file_hold_undo(h, v_admin, NULL);
  IF EXISTS (SELECT 1 FROM profile_notifications WHERE source_entity_id = (j->>'notice_id')::uuid) OR EXISTS (SELECT 1 FROM file_hold_notices WHERE hold_id = h AND state <> 'cancelled') THEN RAISE EXCEPTION 'FAIL: undo left the notice'; END IF;
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok);
  j := file_hold_notice_claim(h);
  -- No clear answer: it may have left, so the same date goes again.
  PERFORM file_hold_notice_finish((j->>'notice_id')::uuid, false, 'unknown');
  UPDATE file_holds SET delete_on = v_today + 28 WHERE id = h;
  j := file_hold_notice_claim(h);
  IF (j->>'delete_on')::date <> v_today + 28 THEN RAISE EXCEPTION 'FAIL: another date for the same email'; END IF;
  -- Seven days without getting through: refused, counted from the first attempt.
  UPDATE file_hold_notices SET first_attempt_on = v_today - 7 WHERE id = (j->>'notice_id')::uuid;
  r := file_hold_notice_finish((j->>'notice_id')::uuid, false, 'provider');
  IF r <> 'refused' OR (SELECT delete_on FROM file_holds WHERE id = h) <> v_today + 23 THEN RAISE EXCEPTION 'FAIL: seven days'; END IF;
  PERFORM file_hold_undo(h, v_admin, NULL);
  -- Stopped before this email: counted from the decision.
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok);
  UPDATE file_hold_notices SET counted_from = v_today - 2 WHERE hold_id = h AND state = 'pending';
  j := file_hold_notice_claim(h);
  r := file_hold_notice_finish((j->>'notice_id')::uuid, false, 'complained');
  IF r <> 'refused' OR (SELECT delete_on FROM file_holds WHERE id = h) <> v_today + 28 THEN RAISE EXCEPTION 'FAIL: already stopped'; END IF;
  PERFORM file_hold_undo(h, v_admin, NULL);
  o := o || E'\nundo, retries and the seven days ok';

  -- 5. later: no day runs, it stays in "Conviene mirar", it is reminded, and notify starts the days
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  j := file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true,
                               p_notice => jsonb_build_object('reason', 'other', 'text', 'Es una foto de otra persona.', 'section', 4, 'later', 'authority_silence', 'asked_on', v_today));
  IF j->>'delete_on' IS NOT NULL OR file_hold_notices_waiting() <> '{}'::uuid[] OR file_holds_due() <> '[]'::jsonb THEN RAISE EXCEPTION 'FAIL: later runs a day: %', j; END IF;
  IF (admin_get_file_holds()->>'cases')::int < 1 OR (admin_get_file_holds()->>'cases')::int <> (SELECT count(*) FROM file_holds WHERE state IN ('holding', 'held', 'releasing', 'waiting') AND delete_on IS NULL) THEN RAISE EXCEPTION 'FAIL: not in Conviene mirar'; END IF;
  UPDATE file_holds SET held_at = now() - interval '61 days', last_reminded_at = NULL WHERE id = h;
  SELECT value INTO v_was FROM app_settings WHERE key = 'admin_digest_email';
  IF coalesce(v_was, '') <> '' AND queue_file_hold_reminders() < 1 THEN RAISE EXCEPTION 'FAIL: not reminded'; END IF;
  UPDATE file_hold_notices SET counted_from = v_today - 60 WHERE hold_id = h AND state = 'later';
  PERFORM file_hold_notice_now(h, v_admin, NULL);
  j := file_hold_notice_claim(h);
  IF (j->>'delete_on')::date <> v_today + 30 OR j->>'member_text' <> 'Es una foto de otra persona.' THEN RAISE EXCEPTION 'FAIL: notify %', j; END IF;
  r := file_hold_notice_finish((j->>'notice_id')::uuid, false, 'no_address');
  IF r <> 'refused' OR (SELECT delete_on FROM file_holds WHERE id = h) <> v_today + 30 THEN RAISE EXCEPTION 'FAIL: counted from a decision two months old'; END IF;
  BEGIN PERFORM file_hold_notice_now(h, v_admin, NULL); RAISE EXCEPTION 'FAIL: told twice';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  PERFORM file_hold_undo(h, v_admin, NULL);
  o := o || E'\ntold later ok';

  -- 6. a blocked account not told yet: one email about both. Told already: only the content.
  UPDATE profiles SET is_blocked = true WHERE id = v_player;
  INSERT INTO account_block_notices (profile_id, former_profile_id, reason_key, terms_section, member_text, internal_note, language, email_state, blocked_by)
  VALUES (v_player, v_player, 'other', 5, 'probe', 'probe', 'es', 'none', v_admin) RETURNING id INTO b;
  IF file_hold_get(h)->>'author_email' <> 'both' THEN RAISE EXCEPTION 'FAIL: check says %', file_hold_get(h)->>'author_email'; END IF;
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok);
  j := file_hold_notice_claim(h);
  IF NOT (j->>'with_account')::boolean OR (SELECT email_state FROM account_block_notices WHERE id = b) <> 'sending' THEN RAISE EXCEPTION 'FAIL: two emails: %', j; END IF;
  PERFORM file_hold_notice_finish((j->>'notice_id')::uuid, true, NULL, NULL, 'probe-3');
  IF (SELECT email_state FROM account_block_notices WHERE id = b) <> 'sent' OR claim_block_email(v_player, 'closed') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: the block still wants to write'; END IF;
  r := file_hold_notice_bounced('probe-3', true, now());
  IF r IS NULL OR (SELECT email_error FROM account_block_notices WHERE id = b) <> 'bounced' THEN RAISE EXCEPTION 'FAIL: the block still says sent'; END IF;
  IF file_hold_notice_in_app((j->>'notice_id')::uuid, 'probe', 'probe') THEN RAISE EXCEPTION 'FAIL: Activity of a closed account'; END IF;
  PERFORM file_hold_undo(h, v_admin, NULL);
  -- Its own email is still on its way, with its own reason: they are not mixed.
  UPDATE account_block_notices SET email_state = 'pending' WHERE id = b;
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok);
  j := file_hold_notice_claim(h);
  IF (j->>'with_account')::boolean OR (SELECT email_state FROM account_block_notices WHERE id = b) <> 'pending' THEN RAISE EXCEPTION 'FAIL: two reasons mixed'; END IF;
  o := o || E'\nblocked account ok';

  -- 7. its owner had removed it: deleted that day, nobody is written to
  PERFORM file_hold_notice_finish((j->>'notice_id')::uuid, true, NULL, NULL, 'probe-4');
  PERFORM file_hold_undo(h, v_admin, NULL);
  DELETE FROM file_hold_taken t USING file_hold_files f WHERE f.id = t.file_id AND f.hold_id = h;
  UPDATE file_hold_files SET owner_removed_at = now() WHERE hold_id = h;
  j := file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true);
  IF j->>'state' <> 'releasing' OR j->>'notice' IS NOT NULL THEN RAISE EXCEPTION 'FAIL: %', j; END IF;
  o := o || E'\nits owner had removed it: no email ok';

  -- 8. it may be a minor's account: nobody writes, and the authority has to know it
  UPDATE profiles SET is_blocked = false WHERE id = v_player;
  DELETE FROM account_block_notices WHERE id = b;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('gallery', v_player || '/probe-m.jpg');
  INSERT INTO gallery_photos (user_id, photo_url, order_index) VALUES (v_player, v_url || 'gallery/' || v_player || '/probe-m.jpg', 9) RETURNING id INTO v_photo;
  h := (file_hold_start(v_admin, NULL, 'gallery_photo', v_photo)->>'id')::uuid;
  UPDATE storage.objects SET bucket_id = 'held-files', name = h || '/' || (SELECT id FROM file_hold_files WHERE hold_id = h) WHERE bucket_id = 'gallery' AND name = v_player || '/probe-m.jpg';
  PERFORM file_hold_finish(h);
  -- found out after the decision, before the email: stopped, and it stays so
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok);
  UPDATE profiles SET frozen_minor_at = now() WHERE id = v_player;
  j := file_hold_notice_claim(h);
  IF j IS NOT NULL OR (SELECT delete_on FROM file_holds WHERE id = h) IS NOT NULL OR NOT EXISTS (SELECT 1 FROM file_hold_notices WHERE hold_id = h AND state = 'withheld' AND error = 'under_18') THEN RAISE EXCEPTION 'FAIL: written to a possible minor'; END IF;
  BEGIN PERFORM file_hold_notice_now(h, v_admin, NULL); RAISE EXCEPTION 'FAIL: notify a possible minor';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  PERFORM file_hold_undo(h, v_admin, NULL);
  -- the authority was not told, or answered before it was told: refused
  FOREACH bad IN ARRAY ARRAY['{"reason":"offensive"}', jsonb_build_object('reason', 'offensive', 'authority_told_on', v_today + 1)::text] LOOP
    BEGIN PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => bad::jsonb); RAISE EXCEPTION 'FAIL: accepted for a minor %', bad;
    EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  BEGIN PERFORM file_hold_release_start(h, v_admin, NULL, 'return', 'authority_says_not_illegal', v_today, false); RAISE EXCEPTION 'FAIL: returned without telling the authority';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  -- frozen after the authority answered: that answer does not count
  BEGIN PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today - 1, true, p_notice => ok || jsonb_build_object('authority_told_on', v_today - 1)); RAISE EXCEPTION 'FAIL: an answer from before it was frozen';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  -- it knew: 30 days from the decision, nobody written, deleted on its day
  j := file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok || jsonb_build_object('authority_told_on', v_today));
  IF j->'notice'->>'state' <> 'withheld' OR (j->>'delete_on')::date <> v_today + 30 OR file_hold_notices_waiting() <> '{}'::uuid[] THEN RAISE EXCEPTION 'FAIL: %', j; END IF;
  -- an adult after all: the normal email, and 30 days from it
  UPDATE profiles SET frozen_minor_at = NULL WHERE id = v_player;
  UPDATE file_holds SET delete_on = v_today WHERE id = h;
  IF file_holds_due() <> '[]'::jsonb OR file_hold_notices_waiting() <> ARRAY[h] THEN RAISE EXCEPTION 'FAIL: an adult deleted without a word'; END IF;
  PERFORM file_hold_notice_now(h, v_admin, NULL);
  j := file_hold_notice_claim(h);
  IF (j->>'delete_on')::date <> v_today + 30 THEN RAISE EXCEPTION 'FAIL: adult %', j; END IF;
  PERFORM file_hold_notice_finish((j->>'notice_id')::uuid, true, NULL, NULL, 'probe-5');
  PERFORM file_hold_undo(h, v_admin, NULL);
  -- silence asked by the authority about a possible minor: kept once they are an adult
  UPDATE profiles SET frozen_minor_at = now() WHERE id = v_player;
  j := file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true,
                               p_notice => ok || jsonb_build_object('authority_told_on', v_today, 'later', 'authority_silence', 'asked_on', v_today));
  IF j->'notice'->>'state' <> 'withheld' OR j->'notice'->>'later' <> 'authority_silence' OR (j->>'delete_on')::date <> v_today + 30 THEN RAISE EXCEPTION 'FAIL: silence %', j; END IF;
  UPDATE profiles SET frozen_minor_at = NULL WHERE id = v_player;
  j := file_hold_notice_claim(h);
  IF j IS NOT NULL OR (SELECT delete_on FROM file_holds WHERE id = h) IS NOT NULL OR NOT EXISTS (SELECT 1 FROM file_hold_notices WHERE hold_id = h AND state = 'later') OR file_hold_notices_waiting() <> '{}'::uuid[] THEN RAISE EXCEPTION 'FAIL: the silence was broken'; END IF;
  PERFORM file_hold_notice_now(h, v_admin, NULL);
  j := file_hold_notice_claim(h);
  IF (j->>'delete_on')::date <> v_today + 30 THEN RAISE EXCEPTION 'FAIL: notify after the silence %', j; END IF;
  PERFORM file_hold_notice_finish((j->>'notice_id')::uuid, true, NULL, NULL, 'probe-7');
  PERFORM file_hold_undo(h, v_admin, NULL);
  -- it goes back: the day the authority was told stays with the case
  UPDATE file_holds SET authority_told_on = NULL WHERE id = h;
  UPDATE profiles SET frozen_minor_at = now() WHERE id = v_player;
  BEGIN
    INSERT INTO gallery_photos (user_id, photo_url, order_index) SELECT v_player, v_url || 'gallery/' || v_player || '/probe-m.jpg', 9 WHERE NOT EXISTS (SELECT 1 FROM gallery_photos WHERE id = v_photo);
    IF NOT EXISTS (SELECT 1 FROM gallery_photos WHERE id = v_photo) THEN UPDATE gallery_photos SET id = v_photo WHERE user_id = v_player AND photo_url LIKE '%/probe-m.jpg'; END IF;
    DELETE FROM file_hold_taken t USING file_hold_files f WHERE f.id = t.file_id AND f.hold_id = h;
    PERFORM file_hold_release_start(h, v_admin, NULL, CASE file_hold_original(h) WHEN 'there' THEN 'return' ELSE 'delete' END, 'authority_says_not_illegal', v_today, false, p_notice => jsonb_build_object('authority_told_on', v_today));
    IF (SELECT authority_told_on FROM file_holds WHERE id = h) IS DISTINCT FROM v_today THEN RAISE EXCEPTION 'FAIL: the day was forgotten'; END IF;
    RAISE EXCEPTION 'undo this part';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'undo this part' THEN RAISE; END IF; END;
  UPDATE profiles SET frozen_minor_at = NULL WHERE id = v_player;
  -- told as an adult, then no birth date in time: nothing is deleted on its day
  PERFORM file_hold_release_start(h, v_admin, NULL, 'delete', 'authority_says_not_illegal', v_today, true, p_notice => ok);
  j := file_hold_notice_claim(h);
  PERFORM file_hold_notice_finish((j->>'notice_id')::uuid, true, NULL, NULL, 'probe-6');
  PERFORM set_config('request.jwt.claims', '', true); -- a member cannot change a birth date once set
  UPDATE profiles SET date_of_birth = NULL, dob_required_since = now() - interval '20 days' WHERE id = v_player;
  UPDATE file_holds SET delete_on = v_today WHERE id = h;
  r := file_holds_due();
  IF r <> '[]' OR (SELECT delete_on FROM file_holds WHERE id = h) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: deleted without the authority knowing (%)', file_hold_author_minor(v_player); END IF;
  o := o || E'\nmay be under 18 ok';
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
