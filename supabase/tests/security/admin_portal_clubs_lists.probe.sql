-- Probe: Clubes, claims, accounts outside the directory and leagues. Run on
-- staging after 20270104110000. Everything is rolled back.
BEGIN;
DO $t$
DECLARE
  v_owner constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_admin text := jsonb_build_object('sub', v_player, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_member text := jsonb_build_object('sub', v_player, 'role', 'authenticated')::text;
  r text := ''; j jsonb; k jsonb; t text; de int; c1 uuid; c2 uuid; c3 uuid; q1 uuid; r1 int; l1 int; l2 int; l3 int; n int; t0 timestamptz;
BEGIN
  SELECT id INTO de FROM countries WHERE code = 'DE';
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL WHERE claimed_profile_id = v_owner;
  PERFORM set_config('request.jwt.claims', v_admin, true);
  -- The test club counts as a real one here, in Germany and with a made-up name.
  UPDATE profiles SET full_name = 'Zzyx Probe', is_test_account = false, is_blocked = false, onboarding_completed = true, base_country_id = de, nationality_country_id = de,
         current_world_club_id = NULL, mens_league_id = NULL, womens_league_id = NULL, world_region_id = NULL, avatar_url = 'https://example.invalid/p.png' WHERE id = v_owner;
  INSERT INTO world_provinces (country_id, name, slug) VALUES (de, 'Zz Region', 'zz-region') RETURNING id INTO r1;
  INSERT INTO world_leagues (name, slug, country_id) VALUES ('Zz One', 'zz-one', de) RETURNING id INTO l1;
  INSERT INTO world_leagues (name, slug, country_id) VALUES ('Zz Two', 'zz-two', de) RETURNING id INTO l2;
  INSERT INTO world_leagues (name, slug, province_id) VALUES ('Zz Regional', 'zz-regional', r1) RETURNING id INTO l3;

  -- Outside: not in the list, then with a similar one, the same one, and taken.
  t0 := clock_timestamp(); k := public.admin_list_outside_accounts();
  r := r || format('outside in %s ms; ', round(extract(epoch FROM clock_timestamp() - t0) * 1000));
  SELECT x INTO j FROM jsonb_array_elements(k) x WHERE x->>'id' = v_owner::text;
  IF j->>'kind' IS DISTINCT FROM 'none' THEN RAISE EXCEPTION 'FAIL: none %', j; END IF;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from) VALUES ('zz1', 'Zzyx Probes', 'zzyx probes', de, 'admin') RETURNING id INTO c1;
  IF (SELECT kind FROM public.admin_world_outside_matches() WHERE id = v_owner) <> 'similar' THEN RAISE EXCEPTION 'FAIL: similar'; END IF;
  IF public.admin_add_club_for_account(v_owner)->>'block' IS DISTINCT FROM 'similar' THEN RAISE EXCEPTION 'FAIL: added over a similar one'; END IF;
  UPDATE profiles SET mens_league_id = l1 WHERE id = v_owner;
  j := public.admin_add_club_for_account(v_owner, true); c2 := (j->>'club')::uuid;
  IF NOT (j->>'done')::boolean OR NOT EXISTS (SELECT 1 FROM world_clubs WHERE id = c2 AND claimed_profile_id = v_owner AND is_claimed AND country_id = de AND men_league_id = l1 AND avatar_url = 'https://example.invalid/p.png')
     OR (SELECT current_world_club_id FROM profiles WHERE id = v_owner) <> c2 OR (SELECT mens_league_id FROM profiles WHERE id = v_owner) IS DISTINCT FROM l1 THEN RAISE EXCEPTION 'FAIL: added %', j; END IF;
  IF public.admin_add_club_for_account(v_owner, true)->>'block' <> 'changed_later' OR EXISTS (SELECT 1 FROM public.admin_world_open_claims() WHERE club_id = c2) THEN RAISE EXCEPTION 'FAIL: twice'; END IF;
  PERFORM public.admin_set_club_owner(c2, NULL);
  IF (SELECT kind FROM public.admin_world_outside_matches() WHERE id = v_owner) <> 'free' OR public.admin_add_club_for_account(v_owner, true)->>'block' <> 'similar' THEN RAISE EXCEPTION 'FAIL: free'; END IF;
  SELECT id INTO q1 FROM profiles WHERE role = 'club' AND id <> v_owner AND NOT EXISTS (SELECT 1 FROM world_clubs WHERE claimed_profile_id = profiles.id) LIMIT 1;
  UPDATE world_clubs SET is_claimed = true, claimed_profile_id = q1 WHERE id = c2;
  SELECT x INTO j FROM jsonb_array_elements(public.admin_list_outside_accounts()) x WHERE x->>'id' = v_owner::text;
  IF j->>'kind' <> 'taken' OR j->'club'->'owner'->>'id' <> q1::text THEN RAISE EXCEPTION 'FAIL: taken %', j; END IF;
  UPDATE profiles SET is_blocked = true WHERE id = v_owner;
  IF public.admin_list_outside_accounts() @> jsonb_build_array(jsonb_build_object('id', v_owner)) THEN RAISE EXCEPTION 'FAIL: a blocked account is listed'; END IF;
  UPDATE profiles SET is_blocked = false WHERE id = v_owner;
  r := r || 'outside ok; ';

  -- Claims: the words of the name, marking, taking away, and one that changed since.
  UPDATE world_clubs SET is_claimed = true, claimed_profile_id = v_owner WHERE id = c1;
  INSERT INTO world_club_claims (world_club_id, profile_id, action, status) VALUES (c1, v_owner, 'claimed_existing', 'auto_approved') RETURNING id INTO q1;
  SELECT x INTO j FROM jsonb_array_elements(public.admin_list_open_claims()) x WHERE x->>'id' = q1::text;
  IF j->>'match' <> 'similar' OR (j->>'pending')::boolean THEN RAISE EXCEPTION 'FAIL: claim %', j; END IF;
  UPDATE profiles SET full_name = 'Zzyx  probes' WHERE id = v_owner;
  SELECT x INTO j FROM jsonb_array_elements(public.admin_list_open_claims()) x WHERE x->>'id' = q1::text;
  IF j->>'match' <> 'same' OR jsonb_array_length(public.admin_list_open_claims()) <> (public.admin_get_clubs()->'claims'->>'n')::int THEN RAISE EXCEPTION 'FAIL: same %', j; END IF;
  n := public.admin_review_claims(ARRAY[q1]);
  IF n <> 1 OR public.admin_review_claims(ARRAY[q1]) <> 0 OR public.admin_revoke_claim(q1)->>'block' <> 'changed_later' THEN RAISE EXCEPTION 'FAIL: reviewed'; END IF;
  UPDATE world_club_claims SET reviewed_at = NULL WHERE id = q1; UPDATE profiles SET current_world_club_id = c1 WHERE id = v_owner;
  -- In two steps: one expression would read the rows as they were before it.
  j := public.admin_revoke_claim(q1);
  IF NOT (j->>'done')::boolean OR (SELECT is_claimed FROM world_clubs WHERE id = c1) OR (SELECT current_world_club_id FROM profiles WHERE id = v_owner) IS NOT NULL
     OR (SELECT status FROM world_club_claims WHERE id = q1) <> 'revoked' THEN
    RAISE EXCEPTION 'FAIL: revoked % % %', (SELECT is_claimed FROM world_clubs WHERE id = c1), (SELECT current_world_club_id = c1 FROM profiles WHERE id = v_owner), (SELECT status FROM world_club_claims WHERE id = q1); END IF;
  -- One still waiting: not marked in a group, and ended without touching the club.
  INSERT INTO world_club_claims (world_club_id, profile_id, action, status) VALUES (c1, v_owner, 'claimed_existing', 'pending') RETURNING id INTO q1;
  IF public.admin_review_claims(ARRAY[q1]) <> 0 THEN RAISE EXCEPTION 'FAIL: waiting was marked'; END IF;
  j := public.admin_revoke_claim(q1);
  IF NOT (j->>'done')::boolean OR (SELECT status FROM world_club_claims WHERE id = q1) <> 'revoked' THEN RAISE EXCEPTION 'FAIL: waiting'; END IF;
  r := r || 'claims ok; ';

  -- Leagues: assign only what is empty, a region with it, rename, move, delete.
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL, women_league_id = NULL, men_league_id = NULL WHERE id IN (c1, c2);
  PERFORM public.admin_set_club_owner(c1, v_owner);
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from, men_league_id) VALUES ('zz3', 'Zzyx Third', 'zzyx third', de, 'admin', l2) RETURNING id INTO c3;
  IF jsonb_array_length((SELECT jsonb_agg(x) FROM jsonb_array_elements(public.admin_clubs_to_assign(de)) x WHERE x->>'id' IN (c1::text, c2::text, c3::text))) <> 3 THEN RAISE EXCEPTION 'FAIL: to assign'; END IF;
  n := public.admin_assign_league(l1, true, true, ARRAY[c1, c3]);
  IF n <> 1 OR (SELECT men_league_id FROM world_clubs WHERE id = c3) <> l2 OR (SELECT women_league_id FROM world_clubs WHERE id = c3) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: it replaced a league'; END IF;
  IF (SELECT (womens_league_id, womens_league_division) FROM profiles WHERE id = v_owner) IS DISTINCT FROM (l1, 'Zz One'::text) THEN RAISE EXCEPTION 'FAIL: the account did not follow'; END IF;
  n := public.admin_assign_league(l3, true, false, ARRAY[c2]);
  IF n <> 1 OR (SELECT province_id FROM world_clubs WHERE id = c2) <> r1 OR public.admin_assign_league(l1, false, true, ARRAY[c2]) <> 0 THEN RAISE EXCEPTION 'FAIL: region'; END IF;
  UPDATE world_leagues SET name = 'Zz First' WHERE id = l1;
  IF (SELECT womens_league_division FROM profiles WHERE id = v_owner) <> 'Zz First' THEN RAISE EXCEPTION 'FAIL: rename'; END IF;
  UPDATE profiles SET mens_league_id = l1 WHERE id = v_player;
  SELECT x INTO j FROM jsonb_array_elements(public.admin_get_leagues()->'leagues') x WHERE x->>'id' = l1::text;
  IF (j->>'clubs')::int <> 1 OR (j->>'women')::int <> 1 OR (j->>'others')::int <> 2 THEN RAISE EXCEPTION 'FAIL: league counts %', j; END IF;
  IF (public.admin_move_league(l1, l3)->>'done')::boolean OR (public.admin_move_league(l1, l1)->>'done')::boolean THEN RAISE EXCEPTION 'FAIL: moved to another place'; END IF;
  j := public.admin_move_league(l1, l2);
  IF (j->>'clubs')::int <> 1 OR (SELECT (women_league_id, men_league_id) FROM world_clubs WHERE id = c1) <> (l2, l2) OR EXISTS (SELECT 1 FROM profiles WHERE l1 IN (mens_league_id, womens_league_id))
     OR (SELECT mens_league_division FROM profiles WHERE id = v_player) <> 'Zz Two' THEN RAISE EXCEPTION 'FAIL: moved %', j; END IF;
  DELETE FROM world_leagues WHERE id = l1;
  r := r || 'leagues ok; ';

  FOREACH t IN ARRAY ARRAY[v_member, ''] LOOP
    PERFORM set_config('request.jwt.claims', t, true);
    FOREACH t IN ARRAY ARRAY['admin_list_open_claims()', 'admin_review_claims(ARRAY[]::uuid[])', format('admin_revoke_claim(%L)', c1), 'admin_list_outside_accounts()', format('admin_add_club_for_account(%L, true)', v_owner), 'admin_get_leagues()', 'admin_clubs_to_assign(1)', 'admin_assign_league(1, true, true, ARRAY[]::uuid[])', 'admin_move_league(1, 2)'] LOOP
      BEGIN EXECUTE 'SELECT public.' || t; RAISE EXCEPTION 'FAIL: open: %', t; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('admin_world_outside_matches', 'spread_world_league_name') AND has_function_privilege('authenticated', oid, 'EXECUTE')) THEN RAISE EXCEPTION 'FAIL: an inner function is open'; END IF;
  r := r || 'members and signed out refused; ';
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
