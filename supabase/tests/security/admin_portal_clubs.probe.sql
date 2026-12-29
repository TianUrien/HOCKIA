-- Probe: Clubes, main page and panel. Run on staging after 20270104100000.
-- Everything is rolled back.
BEGIN;
DO $t$
DECLARE
  v_owner constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_admin text := jsonb_build_object('sub', v_player, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_member text := jsonb_build_object('sub', v_player, 'role', 'authenticated')::text;
  r text := ''; j jsonb; k jsonb; t text; url text := 'https://x.supabase.co/storage/v1/object/public/world-club-logos/zz/probe.png'; v_adm uuid; uk int; eng int; c1 uuid; c2 uuid; c3 uuid; t0 timestamptz; g record;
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

  -- The crests missing for the goal: with that many it is reached, with one less it is not.
  SELECT coalesce(sum(n) FILTER (WHERE crest), 0) + coalesce(sum(n) FILTER (WHERE NOT crest AND pos <= need), 0) AS yes,
         coalesce(sum(n) FILTER (WHERE crest), 0) + coalesce(sum(n) FILTER (WHERE NOT crest AND pos < need), 0) AS no, sum(n) AS whole, max(need) AS need INTO g
    FROM (SELECT x.n, w.avatar_url IS NOT NULL AS crest, row_number() OVER (PARTITION BY w.avatar_url IS NOT NULL ORDER BY x.n DESC, w.club_name, w.id) AS pos, (k->'crests'->>'need')::int AS need
            FROM public.admin_world_club_members() x JOIN world_clubs w ON w.id = x.club_id) y;
  IF g.need > 0 AND NOT (g.yes * 2 >= g.whole AND g.no * 2 < g.whole) THEN RAISE EXCEPTION 'FAIL: goal %', g; END IF;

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

  -- A crest that has to go. Uploader unknown: kept as it is. Uploaded by an
  -- admin: off the club and off the account, with a reason, and the club waits.
  UPDATE world_clubs SET avatar_url = url WHERE id = c1;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('world-club-logos', 'zz/probe.png');
  IF public.admin_get_club(c1)->>'crest_use' <> 'kept' OR (SELECT avatar_url FROM profiles WHERE id = v_owner) <> url THEN RAISE EXCEPTION 'FAIL: unknown uploader'; END IF;
  SELECT id INTO v_adm FROM auth.users WHERE (raw_app_meta_data->>'is_admin')::boolean LIMIT 1;
  UPDATE storage.objects SET owner_id = v_adm::text WHERE bucket_id = 'world-club-logos' AND name = 'zz/probe.png';
  IF public.admin_get_club(c1)->>'crest_use' <> 'account' THEN RAISE EXCEPTION 'FAIL: use %', public.admin_get_club(c1); END IF;
  IF public.admin_remove_crest_for_good(c1, url, NULL, NULL)->>'block' <> 'reason' OR public.admin_remove_crest_for_good(c1, 'other', NULL, 'person')->>'block' <> 'changed_later' THEN RAISE EXCEPTION 'FAIL: went on'; END IF;
  j := public.admin_remove_crest_for_good(c1, url, NULL, 'person');
  IF NOT (j->>'delete')::boolean OR j->'notice'->>'reason' <> 'person' OR (j->'notice'->>'replaced')::boolean
     OR (SELECT avatar_url FROM profiles WHERE id = v_owner) IS NOT NULL OR (SELECT avatar_url FROM world_clubs WHERE id = c1) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: removed %', j; END IF;
  IF jsonb_array_length(public.admin_get_clubs()->'notices') < 1 THEN RAISE EXCEPTION 'FAIL: not waiting'; END IF;
  UPDATE profiles SET is_blocked = true WHERE id = v_owner;
  IF public.admin_get_clubs()->'notices' @> jsonb_build_array(jsonb_build_object('account_id', v_owner)) THEN RAISE EXCEPTION 'FAIL: a blocked account waits to be told'; END IF;
  UPDATE profiles SET is_blocked = false WHERE id = v_owner;
  -- With another crest in its place, asked before it replaces the photo.
  UPDATE world_clubs SET avatar_url = url WHERE id = c1;
  k := public.admin_remove_crest_for_good(c1, url, 'https://example.invalid/new.png', 'offensive');
  IF NOT (k->>'delete')::boolean OR NOT (k->'notice'->>'replaced')::boolean OR (SELECT avatar_url FROM profiles WHERE id = v_owner) <> 'https://example.invalid/new.png' THEN RAISE EXCEPTION 'FAIL: replaced %', k; END IF;
  PERFORM public.admin_crest_notice_written((j->'notice'->>'id')::uuid), public.admin_crest_notice_written((k->'notice'->>'id')::uuid);
  IF EXISTS (SELECT 1 FROM world_crest_notices WHERE club_id = c1 AND written_at IS NULL) THEN RAISE EXCEPTION 'FAIL: still waiting'; END IF;
  -- Another club shows it: kept, nobody is told.
  UPDATE world_clubs SET avatar_url = url WHERE id IN (c1, c2);
  j := public.admin_remove_crest_for_good(c1, url, NULL, 'person');
  IF (j->>'delete')::boolean OR j->'notice' <> 'null'::jsonb THEN RAISE EXCEPTION 'FAIL: shared crest %', j; END IF;
  r := r || 'crest for good ok; ';
  UPDATE profiles SET full_name = 'Completely Other' WHERE id = v_owner;
  IF (SELECT different FROM public.admin_world_open_claims() WHERE club_id = c1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: other name'; END IF;
  -- A blocked account is not offered.
  IF public.admin_find_club_accounts('completely oth')->0->>'club' <> 'Zzyx Probe Hockey Club' THEN RAISE EXCEPTION 'FAIL: find'; END IF;
  UPDATE profiles SET is_blocked = true WHERE id = v_owner;
  IF public.admin_find_club_accounts('completely oth') <> '[]' THEN RAISE EXCEPTION 'FAIL: hidden account offered'; END IF;
  r := r || 'claims ok; ';

  FOREACH t IN ARRAY ARRAY[v_member, ''] LOOP
    PERFORM set_config('request.jwt.claims', t, true);
    FOREACH t IN ARRAY ARRAY['admin_get_clubs()', 'admin_list_clubs()', format('admin_get_club(%L)', c1), 'admin_similar_clubs(''zzyx'', 1)', 'admin_find_club_accounts(''zzyx'')', format('admin_set_club_owner(%L, NULL)', c1), format('admin_remove_crest_for_good(%L, NULL, NULL, NULL)', c1), format('admin_crest_notice_written(%L)', c1)] LOOP
      BEGIN EXECUTE 'SELECT public.' || t; RAISE EXCEPTION 'FAIL: open: %', t; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('world_club_key', 'admin_world_club_members', 'admin_world_club_pairs', 'admin_world_open_claims', 'admin_world_outside_accounts', 'admin_world_clubs_to_invite', 'admin_world_club_row', 'world_crest_use', 'world_crest_notice')
              AND has_function_privilege('authenticated', oid, 'EXECUTE')) THEN RAISE EXCEPTION 'FAIL: an inner function is open'; END IF;
  IF has_table_privilege('authenticated', 'public.world_crest_notices', 'SELECT') OR has_table_privilege('anon', 'public.world_crest_notices', 'SELECT') THEN RAISE EXCEPTION 'FAIL: notices readable'; END IF;
  r := r || 'members and signed out refused; ';
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
