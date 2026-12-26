-- Probe: Clubes, main page and panel. Run on staging after 20270104100000.
-- Everything is rolled back.
BEGIN;
DO $t$
DECLARE
  v_owner constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_admin text := jsonb_build_object('sub', v_player, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_member text := jsonb_build_object('sub', v_player, 'role', 'authenticated')::text;
  r text := ''; j jsonb; k jsonb; t text; uk int; eng int; c1 uuid; c2 uuid; c3 uuid; t0 timestamptz;
BEGIN
  SELECT id INTO uk FROM countries WHERE code = 'GB'; SELECT id INTO eng FROM countries WHERE code = 'GB-ENG';
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL WHERE claimed_profile_id = v_owner;
  PERFORM set_config('request.jwt.claims', v_admin, true);
  j := public.admin_get_clubs();
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from) VALUES ('zz1', 'Zzyx Probe Hockey Club', 'zzyx probe hockey club', eng, 'user') RETURNING id INTO c1;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from) VALUES ('zz2', 'Zzyx Probe HC', 'zzyx probe hc', uk, 'admin') RETURNING id INTO c2;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from) VALUES ('zz3', 'Ñandú Zzqw', 'ñandú zzqw', uk, 'admin') RETURNING id INTO c3;

  -- The page.
  t0 := clock_timestamp(); k := public.admin_get_clubs();
  IF k ? 'head' IS NOT TRUE OR EXISTS (SELECT 1 FROM jsonb_each(k) WHERE value = 'null'::jsonb) THEN RAISE EXCEPTION 'FAIL: a part is missing: %', k; END IF;
  IF (k->'head'->>'clubs')::int <> (j->'head'->>'clubs')::int + 3 OR (k->'head'->>'added')::int <> (j->'head'->>'added')::int + 1
     OR (k->'pairs'->>'n')::int <> (j->'pairs'->>'n')::int + 1 OR (k->'uk'->>'n')::int <> (j->'uk'->>'n')::int + 2 OR (k->'uk'->>'twice')::int <> (j->'uk'->>'twice')::int + 1 THEN
    RAISE EXCEPTION 'FAIL: counts % -> %', j, k; END IF;
  r := r || format('page ok in %s ms; ', round(extract(epoch FROM clock_timestamp() - t0) * 1000));

  -- The directory: a search without accents, and each filter.
  IF public.admin_list_clubs('nandu')->'rows'->0->>'name' IS DISTINCT FROM 'Ñandú Zzqw' THEN RAISE EXCEPTION 'FAIL: search'; END IF;
  IF (public.admin_list_clubs('zzyx', uk)->>'total')::int <> 1 OR (public.admin_list_clubs('zzyx', NULL, true)->>'total')::int <> 0 OR (public.admin_list_clubs('zzyx', NULL, NULL, false)->>'total')::int <> 2 THEN RAISE EXCEPTION 'FAIL: filters'; END IF;
  j := public.admin_list_clubs(NULL, NULL, NULL, NULL, false, 25, 25);
  IF jsonb_array_length(j->'rows') > 25 OR j->'rows' @> (public.admin_list_clubs()->'rows'->0) THEN RAISE EXCEPTION 'FAIL: pages'; END IF;
  IF jsonb_array_length(public.admin_similar_clubs('Zzyx Probe', eng)) < 2 OR public.admin_similar_clubs('Zz', eng) <> '[]' THEN RAISE EXCEPTION 'FAIL: similar %', public.admin_similar_clubs('Zzyx Probe', eng); END IF;
  r := r || 'directory ok; ';

  -- Give it, refuse a second one, take it back.
  j := public.admin_set_club_owner(c1, v_player);
  IF j->>'block' IS DISTINCT FROM 'not_a_club' THEN RAISE EXCEPTION 'FAIL: a player got a club: %', j; END IF;
  j := public.admin_set_club_owner(c1, v_owner);
  IF NOT (j->>'done')::boolean OR (SELECT current_world_club_id FROM profiles WHERE id = v_owner) <> c1 OR public.admin_get_club(c1)->'owner'->>'id' <> v_owner::text THEN RAISE EXCEPTION 'FAIL: not given: %', j; END IF;
  j := public.admin_set_club_owner(c2, v_owner);
  IF j->>'block' IS DISTINCT FROM 'has_club' OR j->>'club' <> 'Zzyx Probe Hockey Club' THEN RAISE EXCEPTION 'FAIL: two clubs: %', j; END IF;
  IF EXISTS (SELECT 1 FROM public.admin_world_open_claims() WHERE club_id = c1) THEN RAISE EXCEPTION 'FAIL: given by us and waiting for review'; END IF;
  j := public.admin_set_club_owner(c1, NULL);
  IF NOT (j->>'done')::boolean OR (SELECT is_claimed FROM world_clubs WHERE id = c1) OR (SELECT current_world_club_id FROM profiles WHERE id = v_owner) IS NOT NULL
     OR EXISTS (SELECT 1 FROM world_club_claims WHERE world_club_id = c1 AND status <> 'revoked') THEN RAISE EXCEPTION 'FAIL: not taken back'; END IF;
  r := r || 'owner ok; ';

  -- A claim by the club itself waits for review; the name decides the group.
  UPDATE profiles SET full_name = 'Zzyx Probe' WHERE id = v_owner;
  UPDATE world_clubs SET is_claimed = true, claimed_profile_id = v_owner WHERE id = c1;
  INSERT INTO world_club_claims (world_club_id, profile_id, action, status) VALUES (c1, v_owner, 'claimed_existing', 'auto_approved');
  IF (SELECT different FROM public.admin_world_open_claims() WHERE club_id = c1) IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: same name'; END IF;
  UPDATE profiles SET full_name = 'Completely Other' WHERE id = v_owner;
  IF (SELECT different FROM public.admin_world_open_claims() WHERE club_id = c1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: other name'; END IF;
  -- A blocked account is not offered.
  IF public.admin_find_club_accounts('completely oth')->0->>'club' <> 'Zzyx Probe Hockey Club' THEN RAISE EXCEPTION 'FAIL: find'; END IF;
  UPDATE profiles SET is_blocked = true WHERE id = v_owner;
  IF public.admin_find_club_accounts('completely oth') <> '[]' THEN RAISE EXCEPTION 'FAIL: hidden account offered'; END IF;
  r := r || 'claims ok; ';

  FOREACH t IN ARRAY ARRAY[v_member, ''] LOOP
    PERFORM set_config('request.jwt.claims', t, true);
    FOREACH t IN ARRAY ARRAY['admin_get_clubs()', 'admin_list_clubs()', format('admin_get_club(%L)', c1), 'admin_similar_clubs(''zzyx'', 1)', 'admin_find_club_accounts(''zzyx'')', format('admin_set_club_owner(%L, NULL)', c1)] LOOP
      BEGIN EXECUTE 'SELECT public.' || t; RAISE EXCEPTION 'FAIL: open: %', t; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('world_club_key', 'admin_world_club_members', 'admin_world_club_pairs', 'admin_world_open_claims', 'admin_world_outside_accounts', 'admin_world_clubs_to_invite', 'admin_world_club_row')
              AND has_function_privilege('authenticated', oid, 'EXECUTE')) THEN RAISE EXCEPTION 'FAIL: an inner function is open'; END IF;
  r := r || 'members and signed out refused; ';
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
