-- Probe: merging two repeated clubs, and putting it back. Run on staging after
-- 20270105100000. Everything is rolled back.
BEGIN;
DO $t$
DECLARE
  v_owner constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_coach constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';
  v_admin text := jsonb_build_object('sub', v_player, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  v_member text := jsonb_build_object('sub', v_player, 'role', 'authenticated')::text;
  u text := 'https://x.supabase.co/storage/v1/object/public/world-club-logos/zz/';
  r text := ''; j jsonb; t text; uk int; eng int; reg int; lw int; lm int; lr int; a uuid; b uuid; c uuid; d uuid; o uuid; e uuid; h1 uuid; h2 uuid; p uuid; f uuid; m bigint; m2 bigint; ph text; feed0 bigint; n0 bigint; q0 bigint; before jsonb; x record;
BEGIN
  SELECT id INTO uk FROM countries WHERE code = 'GB'; SELECT id INTO eng FROM countries WHERE code = 'GB-ENG';
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL WHERE claimed_profile_id = v_owner;
  INSERT INTO world_provinces (country_id, name, slug, display_order) VALUES (eng, 'Zz Region', 'zz-region', 99) RETURNING id INTO reg;
  INSERT INTO world_leagues (country_id, name, slug, display_order) VALUES (eng, 'Zz Women', 'zz-w', 1) RETURNING id INTO lw;
  INSERT INTO world_leagues (country_id, name, slug, display_order) VALUES (uk, 'Zz UK Men', 'zz-m', 1) RETURNING id INTO lm;
  PERFORM set_config('request.jwt.claims', v_admin, true);
  -- a: in England, with an account, no crest. b: in the United Kingdom, crest and two leagues.
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, province_id, created_from) VALUES ('zz1', 'Zzyx Probe', 'zzyx probe', eng, reg, 'admin') RETURNING id INTO a;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, women_league_id, men_league_id, avatar_url, created_from) VALUES ('zz2', 'Zzyx Probe HC', 'zzyx probe hc', uk, lw, lm, u || 'b.png', 'admin') RETURNING id INTO b;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('world-club-logos', 'zz/b.png'), ('world-club-logos', 'zz/e.png');
  INSERT INTO world_club_crest_colors (world_club_id, crest_url, color, palette) VALUES (b, u || 'b.png', '#112233', '{}');
  IF NOT (public.admin_set_club_owner(a, v_owner)->>'done')::boolean THEN RAISE EXCEPTION 'FAIL: setup owner'; END IF;
  SELECT avatar_url INTO ph FROM profiles WHERE id = v_owner;
  UPDATE profiles SET current_world_club_id = b, current_club = 'zzyx probe hc ' WHERE id = v_player;
  UPDATE profiles SET current_world_club_id = b, current_club = 'My own words' WHERE id = v_coach;
  INSERT INTO career_history (user_id, club_name, position_role, years, division_league, entry_type, world_club_id) VALUES (v_player, 'Zzyx Probe HC', 'Midfielder', '2020', '', 'club', b) RETURNING id INTO h1;
  INSERT INTO career_history (user_id, club_name, position_role, years, division_league, entry_type, world_club_id) VALUES (v_player, 'Probe under 21', 'Midfielder', '2019', '', 'club', b) RETURNING id INTO h2;
  SELECT id INTO o FROM opportunities WHERE club_id = v_owner AND status = 'open' LIMIT 1;
  IF o IS NULL THEN RAISE EXCEPTION 'FAIL: the test club has no open role'; END IF;
  UPDATE opportunities SET world_club_id = b, organization_name = 'Zzyx Probe HC' WHERE id = o;
  INSERT INTO user_posts (author_id, content, post_type, metadata) VALUES (v_player, 'probe', 'transfer', jsonb_build_object('club_name', 'Zzyx Probe HC', 'world_club_id', b)) RETURNING id INTO p;
  SELECT id INTO f FROM home_feed_items WHERE source_id = p AND metadata->>'club_world_club_id' = b::text;
  IF f IS NULL THEN RAISE EXCEPTION 'FAIL: setup, no feed entry with the club'; END IF;
  INSERT INTO world_club_claims (world_club_id, profile_id, action, status) VALUES (b, v_owner, 'claimed_existing', 'revoked');
  SELECT to_jsonb(w) INTO before FROM world_clubs w WHERE id = b;

  -- The page and the pairs marked as different.
  j := public.admin_get_club_pairs();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'pairs') y WHERE a::text IN (y->'a'->>'id', y->'b'->>'id') AND b::text IN (y->'a'->>'id', y->'b'->>'id')) THEN RAISE EXCEPTION 'FAIL: pair not listed'; END IF;
  PERFORM public.admin_set_clubs_apart(b, a, true);
  IF EXISTS (SELECT 1 FROM public.admin_world_club_pairs() y WHERE a IN (y.a_id, y.b_id) AND b IN (y.a_id, y.b_id)) OR jsonb_array_length(public.admin_get_club_pairs()->'apart') < 1 THEN RAISE EXCEPTION 'FAIL: apart'; END IF;
  PERFORM public.admin_set_clubs_apart(a, b, false);
  IF NOT EXISTS (SELECT 1 FROM public.admin_world_club_pairs() y WHERE a IN (y.a_id, y.b_id) AND b IN (y.a_id, y.b_id)) THEN RAISE EXCEPTION 'FAIL: compared again'; END IF;
  r := r || 'pairs ok; ';

  -- What it refuses.
  IF public.admin_merge_clubs(b, a, a)->>'block' IS DISTINCT FROM 'owned_goes' OR public.admin_merge_clubs(a, a)->>'block' IS DISTINCT FROM 'gone' OR public.admin_merge_clubs(a, b)->>'block' IS DISTINCT FROM 'place' THEN RAISE EXCEPTION 'FAIL: went on'; END IF;
  SELECT w.id INTO c FROM world_clubs w JOIN countries n ON n.id = w.country_id WHERE n.code NOT LIKE 'GB%' AND w.claimed_profile_id IS NULL LIMIT 1;
  IF public.admin_merge_clubs(a, c, a)->>'block' IS DISTINCT FROM 'far' THEN RAISE EXCEPTION 'FAIL: another country'; END IF;

  -- The plan: England suggested, the women's league fits, the men's is lost.
  j := public.admin_merge_preview(a, b);
  IF j->>'choose' <> 'country' OR (j->>'country_id')::int <> eng OR (j->>'region_id')::int <> reg OR j->'women'->>'from' <> 'other' OR j->'men'->>'name' IS NOT NULL OR j->'lost'->0->>'name' <> 'Zz UK Men' OR jsonb_array_length(j->'lost') <> 1
     OR NOT (j->>'account')::boolean OR j->>'crest' <> 'takes' OR (j->'counts'->>'profiles')::int <> 2 OR (j->'counts'->>'careers')::int <> 2 OR (j->'counts'->>'opportunities')::int <> 1 THEN RAISE EXCEPTION 'FAIL: plan %', j; END IF;
  r := r || 'plan ok; ';

  -- Two accounts: refused, whichever stays.
  UPDATE world_clubs SET is_claimed = true, claimed_profile_id = v_coach WHERE id = b;
  IF public.admin_merge_clubs(a, b, a)->>'block' IS DISTINCT FROM 'both_owned' OR public.admin_merge_clubs(b, a, a)->>'block' IS DISTINCT FROM 'both_owned' THEN RAISE EXCEPTION 'FAIL: two accounts'; END IF;
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL WHERE id = b;
  UPDATE profiles SET current_world_club_id = b, current_club = 'My own words' WHERE id = v_coach;
  SELECT to_jsonb(w) INTO before FROM world_clubs w WHERE id = b;

  -- Merge: everything moved, nobody told.
  SELECT count(*), (SELECT count(*) FROM profile_notifications), (SELECT count(*) FROM net.http_request_queue) INTO feed0, n0, q0 FROM home_feed_items;
  j := public.admin_merge_clubs(a, b, a);
  IF NOT (j->>'done')::boolean THEN RAISE EXCEPTION 'FAIL: merge %', j; END IF;
  SELECT id INTO m FROM world_club_merges ORDER BY id DESC LIMIT 1;
  IF EXISTS (SELECT 1 FROM world_clubs WHERE id = b) THEN RAISE EXCEPTION 'FAIL: still there'; END IF;
  SELECT * INTO x FROM world_clubs WHERE id = a;
  IF x.club_name <> 'Zzyx Probe' OR x.country_id <> eng OR x.women_league_id <> lw OR x.men_league_id IS NOT NULL OR x.avatar_url <> u || 'b.png' OR x.claimed_profile_id <> v_owner THEN RAISE EXCEPTION 'FAIL: kept %', to_jsonb(x); END IF;
  IF (SELECT avatar_url FROM profiles WHERE id = v_owner) IS DISTINCT FROM ph THEN RAISE EXCEPTION 'FAIL: the photo of the account changed'; END IF;
  IF (SELECT womens_league_id FROM profiles WHERE id = v_owner) IS DISTINCT FROM lw THEN RAISE EXCEPTION 'FAIL: the league did not reach the account'; END IF;
  IF (SELECT (current_world_club_id, current_club) FROM profiles WHERE id = v_player) IS DISTINCT FROM (a, 'Zzyx Probe'::text) OR (SELECT (current_world_club_id, current_club) FROM profiles WHERE id = v_coach) IS DISTINCT FROM (a, 'My own words'::text) THEN RAISE EXCEPTION 'FAIL: profiles'; END IF;
  IF (SELECT count(*) FROM career_history WHERE world_club_id = a) <> 2 OR (SELECT club_name FROM career_history WHERE id = h1) <> 'Zzyx Probe' OR (SELECT club_name FROM career_history WHERE id = h2) <> 'Probe under 21' THEN RAISE EXCEPTION 'FAIL: careers'; END IF;
  IF (SELECT (world_club_id, organization_name) FROM opportunities WHERE id = o) IS DISTINCT FROM (a, 'Zzyx Probe'::text) THEN RAISE EXCEPTION 'FAIL: opportunity'; END IF;
  IF (SELECT metadata->>'world_club_id' FROM user_posts WHERE id = p) <> a::text OR (SELECT metadata->>'club_world_club_id' FROM home_feed_items WHERE id = f) <> a::text THEN RAISE EXCEPTION 'FAIL: post or feed'; END IF;
  IF (SELECT crest_url FROM world_club_crest_colors WHERE world_club_id = a) IS DISTINCT FROM u || 'b.png' THEN RAISE EXCEPTION 'FAIL: colours'; END IF;
  IF (SELECT club_id FROM world_club_redirects WHERE old_id = b) <> a THEN RAISE EXCEPTION 'FAIL: old link'; END IF;
  IF (SELECT count(*) FROM home_feed_items) <> feed0 OR (SELECT count(*) FROM profile_notifications) <> n0 THEN RAISE EXCEPTION 'FAIL: somebody was told'; END IF;
  r := r || format('merge ok, %s rows kept, %s calls to the role function, which ignores them; ', (SELECT count(*) FROM world_club_merge_rows WHERE merge_id = m), (SELECT count(*) FROM net.http_request_queue) - q0);

  -- "Cambios": merged, and not recoverable from there.
  j := public.admin_get_world_changes(a);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'rows') y WHERE y->>'merged_into' = 'Zzyx Probe' AND y->>'name' = 'Zzyx Probe HC' AND y->>'block' = 'merged' AND y->>'action' = 'deleted') THEN RAISE EXCEPTION 'FAIL: changes %', j; END IF;

  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'rows') y WHERE y->>'merged_from' = 'Zzyx Probe HC' AND y->>'action' = 'edited' AND y->>'block' IS NULL) THEN RAISE EXCEPTION 'FAIL: the edit of the merge %', j; END IF;
  -- A crest that stays without a club can be deleted at once; one in use cannot.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(j->'rows') y WHERE y->>'spare_crest' IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: a crest in use is offered'; END IF;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, province_id, avatar_url, created_by, created_from) VALUES ('zz4', 'Zzyx Probe Two', 'zzyx probe two', eng, reg, u || 'e.png', v_coach, 'admin') RETURNING id INTO e;
  j := public.admin_merge_clubs(a, e);
  IF NOT (j->>'done')::boolean THEN RAISE EXCEPTION 'FAIL: two crests %', j; END IF;
  SELECT id INTO m2 FROM world_club_merges ORDER BY id DESC LIMIT 1;
  j := public.admin_get_world_changes(a);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'rows') y WHERE y->>'name' = 'Zzyx Probe Two' AND y->>'spare_crest' = u || 'e.png') THEN RAISE EXCEPTION 'FAIL: the unused crest is not offered'; END IF;
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  DELETE FROM storage.objects WHERE bucket_id = 'world-club-logos' AND name = 'zz/e.png';
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.admin_get_world_changes(a)->'rows') y WHERE y->>'spare_crest' IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: offered again'; END IF;
  PERFORM public.world_club_merge_undo(m2);
  IF (SELECT avatar_url FROM world_clubs WHERE id = e) IS NOT NULL OR (SELECT avatar_url FROM world_clubs WHERE id = a) IS NULL THEN RAISE EXCEPTION 'FAIL: came back with a crest that is gone'; END IF;
  r := r || 'unused crest ok; ';

  -- A third club merged on top: the first cannot be undone before it.
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, province_id, created_from) VALUES ('zz3', 'Zzyx Probes', 'zzyx probes', eng, reg, 'admin') RETURNING id INTO d;
  PERFORM public.admin_set_club_owner(a, NULL);
  j := public.admin_merge_clubs(d, a);
  IF NOT (j->>'done')::boolean OR (SELECT club_id FROM world_club_redirects WHERE old_id = b) <> d THEN RAISE EXCEPTION 'FAIL: chain %', j; END IF;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  BEGIN PERFORM public.world_club_merge_undo(m); RAISE EXCEPTION 'FAIL: undone out of order'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The club that stayed is gone%' THEN RAISE; END IF; END;
  PERFORM public.world_club_merge_undo((SELECT max(id) FROM world_club_merges));
  IF (SELECT club_id FROM world_club_redirects WHERE old_id = b) <> a OR (SELECT current_world_club_id FROM profiles WHERE id = v_player) <> a THEN RAISE EXCEPTION 'FAIL: chain back'; END IF;

  -- Undo: what nobody changed goes back; what somebody changed stays.
  UPDATE profiles SET current_world_club_id = d WHERE id = v_coach;
  j := public.world_club_merge_undo(m);
  SELECT * INTO x FROM world_clubs WHERE id = a;
  IF x.women_league_id IS NOT NULL OR x.avatar_url IS NOT NULL THEN RAISE EXCEPTION 'FAIL: kept club not back %', to_jsonb(x); END IF;
  IF (SELECT to_jsonb(w) - 'updated_at' FROM world_clubs w WHERE id = b) <> before - 'updated_at' THEN RAISE EXCEPTION 'FAIL: not as it was'; END IF;
  IF (SELECT (current_world_club_id, current_club) FROM profiles WHERE id = v_player) IS DISTINCT FROM (b, 'zzyx probe hc '::text) OR (SELECT current_world_club_id FROM profiles WHERE id = v_coach) <> d
     OR (SELECT (world_club_id, club_name) FROM career_history WHERE id = h1) IS DISTINCT FROM (b, 'Zzyx Probe HC'::text) OR (SELECT (world_club_id, organization_name) FROM opportunities WHERE id = o) IS DISTINCT FROM (b, 'Zzyx Probe HC'::text)
     OR (SELECT metadata->>'world_club_id' FROM user_posts WHERE id = p) <> b::text OR (SELECT world_club_id FROM world_club_crest_colors WHERE crest_url = u || 'b.png') <> b OR EXISTS (SELECT 1 FROM world_club_redirects WHERE old_id = b) THEN RAISE EXCEPTION 'FAIL: not all back %', j; END IF;
  r := r || format('undo ok %s; ', j);

  -- A deleted account leaves the record; the purge takes the rest.
  IF NOT EXISTS (SELECT 1 FROM world_club_merge_rows WHERE account_id = v_player) THEN RAISE EXCEPTION 'FAIL: account not marked'; END IF;
  IF EXISTS (SELECT 1 FROM world_club_merge_rows WHERE account_id IS NULL AND kind NOT IN ('contact', 'redirect')) THEN RAISE EXCEPTION 'FAIL: a row without its account'; END IF;
  UPDATE world_directory_changes SET created_at = now() - interval '13 months' WHERE id = (SELECT gone_change FROM world_club_merges WHERE id = m);
  PERFORM public.purge_world_directory_changes();
  IF EXISTS (SELECT 1 FROM world_club_merges WHERE id = m) OR EXISTS (SELECT 1 FROM world_club_merge_rows WHERE merge_id = m) THEN RAISE EXCEPTION 'FAIL: kept for more than 12 months'; END IF;

  -- Members have none of it; the old links are the only thing they read.
  PERFORM set_config('request.jwt.claims', v_member, true);
  FOREACH t IN ARRAY ARRAY['admin_get_club_pairs()', format('admin_merge_preview(%L, %L)', a, b), format('admin_merge_clubs(%L, %L, %L)', a, b, a), format('admin_set_clubs_apart(%L, %L, true)', a, b)] LOOP
    BEGIN EXECUTE 'SELECT public.' || t; RAISE EXCEPTION 'FAIL: a member ran %', t; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Unauthorized%' THEN RAISE; END IF; END;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.world_club_merge_undo(bigint)', 'EXECUTE') OR has_function_privilege('anon', 'public.admin_merge_clubs(uuid,uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.world_club_merge_plan(uuid,uuid,uuid)', 'EXECUTE')
     OR has_table_privilege('authenticated', 'public.world_club_merges', 'SELECT') OR has_table_privilege('authenticated', 'public.world_club_merge_rows', 'SELECT') OR has_table_privilege('authenticated', 'public.world_clubs_apart', 'SELECT')
     OR NOT has_table_privilege('anon', 'public.world_club_redirects', 'SELECT') OR has_table_privilege('authenticated', 'public.world_club_redirects', 'INSERT') OR has_table_privilege('authenticated', 'public.world_club_redirects', 'UPDATE') THEN RAISE EXCEPTION 'FAIL: permissions'; END IF;
  RAISE EXCEPTION 'PROBE RESULTS: %', r || 'permissions ok';
END $t$;
ROLLBACK;
