-- Probe: Usuarios, Países, Género y posición. Run against staging after
-- 20270102100000. Everything is rolled back. Turns the staging test player
-- 48111dbd and club 38965930 into non-test rows inside the transaction only.
BEGIN;
DO $t$
DECLARE
  v_club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  v_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_admin text := jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text;
  r text := ''; u jsonb; u2 jsonb; c jsonb; g jsonb; t jsonb; f text; v_eng int; v_gb0 int; v_gb1 int; t0 timestamptz;
BEGIN
  UPDATE profiles SET is_test_account = false, is_blocked = false WHERE id IN (v_club, v_player);
  UPDATE profiles SET gender = 'Women', position = 'goalkeeper', base_country_id = NULL WHERE id = v_player;
  PERFORM set_config('request.jwt.claims', v_admin, true);
  t0 := clock_timestamp();
  u := public.admin_get_users(); c := public.admin_get_users_countries(); g := public.admin_get_users_gender(); t := public.admin_get_today();
  r := r || 'ms=' || round(extract(epoch FROM clock_timestamp() - t0) * 1000) || '; ';

  FOR f IN SELECT e.key FROM jsonb_each(u) e WHERE e.value = 'null'::jsonb LOOP RAISE EXCEPTION 'FAIL: block % could not be read', f; END LOOP;
  IF (u->'groups'->>'registered')::int <> (u->'groups'->>'members')::int + (u->'groups'->>'unfinished')::int + (u->'groups'->>'under18')::int + (u->'groups'->>'blocked')::int THEN RAISE EXCEPTION 'FAIL: groups do not add up %', u->'groups'; END IF;
  IF u->'groups'->>'members' <> t->'numbers'->>'members' THEN RAISE EXCEPTION 'FAIL: members differ from Hoy'; END IF;
  IF (SELECT sum(value::int) FROM jsonb_each_text(u->'roles')) <> (u->'groups'->>'members')::int THEN RAISE EXCEPTION 'FAIL: roles do not add up'; END IF;
  IF (u->'players'->>'men')::int + (u->'players'->>'women')::int + (u->'players'->>'no_gender')::int <> (u->'roles'->>'player')::int THEN RAISE EXCEPTION 'FAIL: genders do not add up'; END IF;
  IF (SELECT sum(value::int) FROM jsonb_array_elements_text(u->'unfinished'->'by_reminders')) <> (u->'groups'->>'unfinished')::int THEN RAISE EXCEPTION 'FAIL: reminders do not add up'; END IF;
  IF (SELECT coalesce(sum((e->>'members')::int), 0) FROM jsonb_array_elements(c->'rows') e) + (c->>'no_country')::int <> (u->'groups'->>'members')::int THEN RAISE EXCEPTION 'FAIL: countries do not add up'; END IF;
  IF g->'women'->>'members' <> u->'players'->>'women' OR g->'men'->>'members' <> u->'players'->>'men' OR g->>'roles' <> u->'players'->>'open_roles' THEN RAISE EXCEPTION 'FAIL: detail page differs from Usuarios'; END IF;
  IF g->'all'->>'members' <> u->'roles'->>'player' OR g->'all'->>'roles' <> g->>'roles' OR (SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(u->'players'->'open_positions')) <> (g->>'roles')::int THEN RAISE EXCEPTION 'FAIL: everyone does not add up'; END IF;
  IF (SELECT bool_or((m->>'men')::int + (m->>'women')::int > (m->>'all')::int) FROM jsonb_array_elements(g->'months') m) THEN RAISE EXCEPTION 'FAIL: a month has more men and women than players'; END IF;
  IF jsonb_array_length(g->'positions') <> 4 OR jsonb_array_length(g->'months') <> 5 OR jsonb_array_length(u->'months') <> 7 THEN RAISE EXCEPTION 'FAIL: shape'; END IF;
  IF (SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(u->'origins')) <> (u->'joined'->>'now')::int THEN RAISE EXCEPTION 'FAIL: origins do not add up to the new members'; END IF;
  r := r || 'sums ok; same as Hoy; ';

  -- The two lists of the directory hold exactly the people counted.
  IF (SELECT count(*) FROM public.admin_search_profiles(p_group => 'unfinished', p_limit => 1000)) <> (u->'groups'->>'unfinished')::int THEN RAISE EXCEPTION 'FAIL: list of unfinished'; END IF;
  IF (SELECT count(*) FROM public.admin_search_profiles(p_group => 'no_birth_date', p_limit => 1000)) <> (u->'age'->>'people')::int - (u->'age'->>'confirmed')::int THEN RAISE EXCEPTION 'FAIL: list without birth date'; END IF;
  IF (SELECT count(*) FROM public.admin_search_profiles(NULL, NULL, NULL, false, NULL, NULL, 1000, 0)) <> (u->'groups'->>'registered')::int THEN RAISE EXCEPTION 'FAIL: the old call'; END IF;
  r := r || 'lists match; ';

  -- England counts as the United Kingdom.
  SELECT id INTO v_eng FROM countries WHERE code = 'GB-ENG';
  SELECT coalesce(sum((e->>'players')::int), 0) INTO v_gb0 FROM jsonb_array_elements(c->'rows') e WHERE e->>'country' = 'GB';
  UPDATE profiles SET base_country_id = v_eng WHERE id = v_player;
  c := public.admin_get_users_countries();
  SELECT coalesce(sum((e->>'players')::int), 0) INTO v_gb1 FROM jsonb_array_elements(c->'rows') e WHERE e->>'country' = 'GB';
  IF v_gb1 <> v_gb0 + 1 THEN RAISE EXCEPTION 'FAIL: England is not GB (% -> %)', v_gb0, v_gb1; END IF;
  r := r || 'England is GB; ';

  -- Blocked: leaves the members and is counted once, as blocked.
  UPDATE profiles SET is_blocked = true, frozen_minor_at = now() WHERE id = v_player;
  u2 := public.admin_get_users();
  IF (u2->'groups'->>'members')::int <> (u->'groups'->>'members')::int - 1 OR (u2->'groups'->>'blocked')::int <> (u->'groups'->>'blocked')::int + 1
     OR u2->'groups'->>'registered' <> u->'groups'->>'registered' OR u2->'groups'->>'under18' <> u->'groups'->>'under18' THEN RAISE EXCEPTION 'FAIL: blocked % -> %', u->'groups', u2->'groups'; END IF;
  r := r || 'one group each; ';

  IF u::text || c::text || g::text ~ '@' THEN RAISE EXCEPTION 'FAIL: an address left the function'; END IF;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  FOREACH f IN ARRAY ARRAY['admin_get_users', 'admin_get_users_countries', 'admin_get_users_gender'] LOOP
    BEGIN EXECUTE format('SELECT public.%I()', f); RAISE EXCEPTION 'FAIL member accepted by %', f;
    EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
    IF has_function_privilege('anon', format('public.%I()', f), 'EXECUTE') THEN RAISE EXCEPTION 'FAIL signed out may call %', f; END IF;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.admin_base_people()', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL: members may call the base'; END IF;
  r := r || 'members and signed out refused; ';
  RAISE EXCEPTION 'PROBE RESULTS: % | %', r, u - 'countries';
END $t$;
ROLLBACK;
