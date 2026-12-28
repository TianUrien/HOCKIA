-- Probe: changes to the club directory. Run against staging after
-- 20270103100000. Everything is rolled back. Uses the staging test club
-- account 38965930 and test player 48111dbd inside the transaction only.
BEGIN;
DO $t$
DECLARE
  v_owner constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_admin text := jsonb_build_object('sub', v_player, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_member text := jsonb_build_object('sub', v_player, 'role', 'authenticated')::text;
  r text := ''; c1 uuid; c2 uuid; v_country int; v_region int; l1 int; l2 int; j jsonb; v_id bigint; v_opp uuid; n int; t text; v_gone uuid := gen_random_uuid();
BEGIN
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL WHERE claimed_profile_id = v_owner;
  SELECT id INTO v_country FROM countries WHERE code = 'ES';
  PERFORM set_config('request.jwt.claims', v_admin, true);
  INSERT INTO world_provinces (name, slug, country_id) VALUES ('Zz region', 'zz-region', v_country) RETURNING id INTO v_region;
  INSERT INTO world_leagues (name, slug, province_id) VALUES ('Zz one', 'zz-one', v_region) RETURNING id INTO l1;
  INSERT INTO world_leagues (name, slug, province_id) VALUES ('Zz two', 'zz-two', v_region) RETURNING id INTO l2;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, province_id, men_league_id, created_from) VALUES ('zz_probe_1', 'Zz Old Name', 'zz old name', v_country, v_region, l1, 'admin') RETURNING id INTO c1;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from) VALUES ('zz_probe_2', 'Zz Empty', 'zz empty', v_country, 'admin') RETURNING id INTO c2;
  IF (SELECT count(*) FROM world_directory_changes WHERE action = 'added' AND name LIKE 'Zz%') <> 5 THEN RAISE EXCEPTION 'FAIL: additions not written'; END IF;

  -- Two members of the club: one shows its name, the other wrote their own.
  UPDATE profiles SET current_world_club_id = c1, current_club = ' ZZ old name ' WHERE id = v_player;
  UPDATE profiles SET current_world_club_id = c1, current_club = 'My own words' WHERE id = v_owner;
  UPDATE career_history SET world_club_id = c1, club_name = 'Zz Old Name' WHERE id = (SELECT id FROM career_history WHERE user_id = v_player LIMIT 1);
  SELECT id INTO v_opp FROM opportunities WHERE club_id = v_owner LIMIT 1;
  UPDATE opportunities SET world_club_id = c1, organization_name = 'Zz Old Name' WHERE id = v_opp;
  UPDATE world_clubs SET is_claimed = true, claimed_profile_id = v_owner WHERE id = c1;
  UPDATE profiles SET mens_league_id = l1, world_region_id = v_region WHERE id = v_owner;

  UPDATE world_clubs SET club_name = 'Zz New Name', club_name_normalized = 'zz new name', men_league_id = l2 WHERE id = c1;
  IF (SELECT current_club FROM profiles WHERE id = v_player) <> 'Zz New Name' OR (SELECT current_club FROM profiles WHERE id = v_owner) <> 'My own words' THEN RAISE EXCEPTION 'FAIL: the name in profiles'; END IF;
  IF EXISTS (SELECT 1 FROM career_history WHERE world_club_id = c1 AND club_name <> 'Zz New Name') THEN RAISE EXCEPTION 'FAIL: the name in careers'; END IF;
  IF v_opp IS NOT NULL AND (SELECT organization_name FROM opportunities WHERE id = v_opp) <> 'Zz New Name' THEN RAISE EXCEPTION 'FAIL: the name in opportunities'; END IF;
  IF (SELECT mens_league_id FROM profiles WHERE id = v_owner) <> l2 THEN RAISE EXCEPTION 'FAIL: the league did not reach the owner'; END IF;
  SELECT id INTO v_id FROM world_directory_changes WHERE target_id = c1::text AND action = 'edited' ORDER BY id DESC LIMIT 1;
  IF (SELECT old_data FROM world_directory_changes WHERE id = v_id) <> jsonb_build_object('club_name', 'Zz Old Name', 'men_league_id', l1) THEN RAISE EXCEPTION 'FAIL: what was kept: %', (SELECT old_data FROM world_directory_changes WHERE id = v_id); END IF;
  r := r || 'rename and leagues reach the members; ';

  -- The owner still edits their own leagues, and that is not an admin change.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM world_directory_changes;
  UPDATE profiles SET mens_league_id = l1 WHERE id = v_owner;
  IF (SELECT men_league_id FROM world_clubs WHERE id = c1) <> l1 OR (SELECT count(*) FROM world_directory_changes) <> n THEN RAISE EXCEPTION 'FAIL: the owner''s own edit'; END IF;
  r := r || 'owner edits as before; ';

  -- Undo: refused when a field changed later, done otherwise.
  PERFORM set_config('request.jwt.claims', v_admin, true);
  j := public.admin_undo_world_change(v_id);
  IF j->>'block' IS DISTINCT FROM 'changed_later' THEN RAISE EXCEPTION 'FAIL: undo over a later change: %', j; END IF;
  UPDATE world_clubs SET men_league_id = l2 WHERE id = c1;
  j := public.admin_undo_world_change(v_id);
  IF NOT (j->>'done')::boolean THEN RAISE EXCEPTION 'FAIL: undo: %', j; END IF;
  IF (SELECT (club_name, club_name_normalized, men_league_id) FROM world_clubs WHERE id = c1) <> ('Zz Old Name'::text, 'zz old name'::text, l1) OR (SELECT current_club FROM profiles WHERE id = v_player) <> 'Zz Old Name' THEN RAISE EXCEPTION 'FAIL: not back'; END IF;
  j := public.admin_undo_world_change(v_id);
  IF j->>'block' <> 'undone' THEN RAISE EXCEPTION 'FAIL: undone twice'; END IF;
  -- Taking back what was taken back.
  SELECT id INTO v_id FROM world_directory_changes WHERE undo_of = v_id;
  j := public.admin_undo_world_change(v_id);
  IF NOT (j->>'done')::boolean OR (SELECT club_name FROM world_clubs WHERE id = c1) <> 'Zz New Name' OR (SELECT current_club FROM profiles WHERE id = v_player) <> 'Zz New Name' THEN RAISE EXCEPTION 'FAIL: redo: %', j; END IF;

  -- A crest replaces the owner's photo; taking it back returns both, and again.
  SELECT count(*) INTO n FROM world_directory_changes;
  UPDATE profiles SET avatar_url = 'https://example.invalid/own.png', avatar_full_url = 'https://example.invalid/own-full.png' WHERE id = v_owner;
  UPDATE world_clubs SET avatar_url = NULL WHERE id = c1;
  UPDATE world_clubs SET avatar_url = 'https://example.invalid/crest.png' WHERE id = c1;
  IF (SELECT avatar_url FROM profiles WHERE id = v_owner) <> 'https://example.invalid/crest.png' THEN RAISE EXCEPTION 'FAIL: the crest did not reach the owner'; END IF;
  SELECT max(id) INTO v_id FROM world_directory_changes WHERE target_id = c1::text;
  j := public.admin_undo_world_change(v_id);
  IF NOT (j->>'done')::boolean OR (SELECT avatar_url FROM world_clubs WHERE id = c1) IS NOT NULL
     OR (SELECT (avatar_url, avatar_full_url) FROM profiles WHERE id = v_owner) <> ('https://example.invalid/own.png'::text, 'https://example.invalid/own-full.png'::text) THEN RAISE EXCEPTION 'FAIL: the owner''s photo did not come back: %', j; END IF;
  SELECT id INTO v_id FROM world_directory_changes WHERE undo_of = v_id;
  j := public.admin_undo_world_change(v_id);
  IF NOT (j->>'done')::boolean OR (SELECT avatar_url FROM world_clubs WHERE id = c1) <> 'https://example.invalid/crest.png' OR (SELECT avatar_url FROM profiles WHERE id = v_owner) <> 'https://example.invalid/crest.png' THEN RAISE EXCEPTION 'FAIL: the crest did not come back: %', j; END IF;
  -- The owner's own upload afterwards still reaches the club, as always.
  UPDATE profiles SET avatar_url = 'https://example.invalid/own2.png' WHERE id = v_owner;
  IF (SELECT avatar_url FROM world_clubs WHERE id = c1) <> 'https://example.invalid/own2.png' THEN RAISE EXCEPTION 'FAIL: owner''s upload no longer reaches the club'; END IF;
  UPDATE world_clubs SET avatar_url = 'https://example.invalid/only-club.png' WHERE id = c2;
  UPDATE profiles SET is_blocked = true WHERE id = v_owner;
  IF NOT public.admin_world_crest_in_use('https://example.invalid/own2.png', c1) OR public.admin_world_crest_in_use('https://example.invalid/only-club.png', c2) OR NOT public.admin_world_crest_in_use('https://example.invalid/only-club.png', c1) THEN RAISE EXCEPTION 'FAIL: crest in use'; END IF;
  UPDATE profiles SET is_blocked = false WHERE id = v_owner;
  UPDATE world_clubs SET avatar_url = NULL WHERE id = c2;
  r := r || 'owner photo comes back; ';
  r := r || 'undo ok; ';

  -- Delete: refused while in use, by anyone, with the counts.
  FOREACH t IN ARRAY ARRAY[format('DELETE FROM world_clubs WHERE id = %L', c1), format('DELETE FROM world_leagues WHERE id = %s', l2), format('DELETE FROM world_provinces WHERE id = %s', v_region)] LOOP
    BEGIN EXECUTE t; RAISE EXCEPTION 'FAIL: deleted: %', t;
    EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  IF (SELECT count(*) FROM world_leagues WHERE province_id = v_region) <> 2 THEN RAISE EXCEPTION 'FAIL: leagues lost'; END IF;
  DELETE FROM world_clubs WHERE id = c2;
  SELECT id INTO v_id FROM world_directory_changes WHERE target_id = c2::text AND action = 'deleted';
  j := public.admin_undo_world_change(v_id);
  IF NOT (j->>'done')::boolean OR (SELECT club_name FROM world_clubs WHERE id = c2) <> 'Zz Empty' THEN RAISE EXCEPTION 'FAIL: not recovered: %', j; END IF;
  j := public.admin_undo_world_change((SELECT id FROM world_directory_changes WHERE undo_of = v_id));
  IF NOT (j->>'done')::boolean OR EXISTS (SELECT 1 FROM world_clubs WHERE id = c2) THEN RAISE EXCEPTION 'FAIL: deleted again: %', j; END IF;
  j := public.admin_undo_world_change((SELECT max(id) FROM world_directory_changes WHERE target_id = c2::text AND action = 'deleted'));
  IF NOT (j->>'done')::boolean THEN RAISE EXCEPTION 'FAIL: recovered twice: %', j; END IF;
  r := r || 'safe delete and recover; ';

  -- Taking the club from the account clears the account's link too.
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL WHERE id = c1;
  IF (SELECT current_world_club_id FROM profiles WHERE id = v_owner) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: stale link'; END IF;

  -- A crest whose file is gone cannot come back.
  UPDATE world_clubs SET avatar_url = 'https://x.supabase.co/storage/v1/object/public/world-club-logos/zz/none.png' WHERE id = c1;
  UPDATE world_clubs SET avatar_url = NULL WHERE id = c1;
  SELECT id INTO v_id FROM world_directory_changes WHERE target_id = c1::text ORDER BY id DESC LIMIT 1;
  IF public.admin_undo_world_change(v_id)->>'block' <> 'file_gone' THEN RAISE EXCEPTION 'FAIL: crest without file'; END IF;

  j := public.admin_get_world_changes(c1);
  IF (j->>'total')::int < 5 OR j::text ~ '@|https?://[^"]*none.png' OR j->'rows'->0->'old'->>'avatar_url' <> 'true' THEN RAISE EXCEPTION 'FAIL: the list: %', j; END IF;
  r := r || 'list ok; ';

  -- A deleted account leaves every row; its clubs come back without it.
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO auth.users (id, email) VALUES (v_gone, 'zz-probe@example.invalid');
  INSERT INTO profiles (id, email, full_name, role) VALUES (v_gone, 'zz-probe@example.invalid', 'Zz Gone', 'club') ON CONFLICT (id) DO UPDATE SET role = 'club';
  PERFORM set_config('request.jwt.claims', v_admin, true);
  UPDATE world_clubs SET created_by = v_gone, avatar_url = 'https://x.supabase.co/storage/v1/object/public/avatars/' || v_gone || '/a.png' WHERE id = c2;
  DELETE FROM world_clubs WHERE id = c2;
  UPDATE world_clubs SET is_claimed = true, claimed_profile_id = v_gone WHERE id = c1;
  DELETE FROM auth.users WHERE id = v_gone;
  DELETE FROM profiles WHERE id = v_gone;
  IF EXISTS (SELECT 1 FROM world_directory_changes WHERE coalesce(old_data::text, '') || coalesce(new_data::text, '') LIKE '%' || v_gone || '%') THEN RAISE EXCEPTION 'FAIL: a deleted account is still there'; END IF;
  SELECT id INTO v_id FROM world_directory_changes WHERE target_id = c1::text AND new_data ? 'claimed_profile_id' AND account_removed ORDER BY id DESC LIMIT 1;
  IF v_id IS NULL OR public.admin_undo_world_change(v_id)->>'block' <> 'account_removed' THEN RAISE EXCEPTION 'FAIL: undo towards a deleted account'; END IF;
  SELECT id INTO v_id FROM world_directory_changes WHERE target_id = c2::text AND action = 'deleted' ORDER BY id DESC LIMIT 1;
  j := public.admin_undo_world_change(v_id);
  IF NOT (j->>'done')::boolean OR (SELECT (created_by IS NULL AND claimed_profile_id IS NULL AND NOT is_claimed AND avatar_url IS NULL) FROM world_clubs WHERE id = c2) IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: recovered with the account: %', j; END IF;
  r := r || 'deleted accounts leave; ';

  -- The sweep of unused photos also runs, with its new source.
  PERFORM public.enqueue_orphaned_storage_objects(1);
  UPDATE world_directory_changes SET created_at = now() - interval '13 months' WHERE target_id = c1::text;
  n := public.purge_world_directory_changes();
  IF n < 5 OR NOT EXISTS (SELECT 1 FROM storage_cleanup_queue WHERE object_path = 'zz/none.png') THEN RAISE EXCEPTION 'FAIL: purge %', n; END IF;
  r := r || 'purge ok; ';

  -- Members and visitors: nothing.
  FOREACH t IN ARRAY ARRAY[v_member, ''] LOOP
    PERFORM set_config('request.jwt.claims', t, true);
    BEGIN PERFORM public.admin_get_world_changes(); RAISE EXCEPTION 'FAIL: list open'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
    BEGIN PERFORM public.admin_undo_world_change(1); RAISE EXCEPTION 'FAIL: undo open'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
    BEGIN PERFORM public.admin_world_crest_in_use('x', NULL); RAISE EXCEPTION 'FAIL: crest use open'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  END LOOP;
  IF has_function_privilege('anon', 'public.admin_get_world_changes(uuid,integer,integer)', 'EXECUTE') OR has_function_privilege('anon', 'public.admin_undo_world_change(bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.purge_world_directory_changes()', 'EXECUTE') OR has_table_privilege('authenticated', 'public.world_directory_changes', 'SELECT') THEN RAISE EXCEPTION 'FAIL: grants'; END IF;
  r := r || 'members and signed out refused; ';
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
