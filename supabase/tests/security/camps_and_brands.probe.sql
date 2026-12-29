-- Probe: Camps & brands (20270113100000). Run against staging after the
-- migration. Rolled back. Expected: "camps and brands: all ok".
BEGIN;
DO $t$
DECLARE v_brand uuid; v_owner uuid; v_other uuid; v_player uuid; v_country int; v_a uuid; v_b uuid; v_c uuid; fn text; n int; k text;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('set_brand_offer_kind', 'get_my_brand_offer_kinds', 'get_camps_and_brands', 'camps_page_enabled', 'duplicate_brand_offer') LOOP
    IF has_function_privilege('anon', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: a visitor can run %', fn; END IF;
  END LOOP;
  IF has_column_privilege('authenticated', 'public.brand_offers', 'kind', 'update') THEN RAISE EXCEPTION 'FAIL: members can write kind'; END IF;

  SELECT b.id, b.profile_id INTO v_brand, v_owner FROM brands b WHERE brand_is_visible(b.id) ORDER BY b.created_at LIMIT 1;
  -- Staging has one brand: a second one, on a club's account, for this transaction.
  SET LOCAL session_replication_role = replica;
  INSERT INTO brands (profile_id, slug, name)
  SELECT p.id, 'probe-second-brand', 'Probe second brand' FROM profiles p
   WHERE p.role = 'club' AND NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM brands b WHERE b.profile_id = p.id) LIMIT 1 RETURNING id INTO v_other;
  SET LOCAL session_replication_role = origin;
  SELECT p.id, p.base_country_id INTO v_player, v_country FROM profiles p
   WHERE p.role = 'player' AND p.base_country_id IS NOT NULL AND p.date_of_birth < now() - interval '19 years'
     AND NOT coalesce(p.is_blocked, false) AND p.frozen_minor_at IS NULL LIMIT 1;
  IF v_brand IS NULL OR v_other IS NULL OR v_player IS NULL THEN RAISE EXCEPTION 'FAIL: needs a brand, a club and an adult player'; END IF;
  DELETE FROM brand_offers; DELETE FROM brand_hides WHERE user_id = v_player;
  INSERT INTO brand_offers (brand_id, status, title, body, link_url, country_ids, roles, starts_at, ends_at, submitted_at, live_at)
  VALUES (v_brand, 'live', 'A', 'Body', 'https://x.example', ARRAY[v_country], ARRAY['player'], now(), now() + interval '9 days', now(), now() - interval '2 days') RETURNING id INTO v_a;
  INSERT INTO brand_offers (brand_id, status, title, body, link_url, country_ids, roles, starts_at, ends_at, submitted_at, live_at)
  VALUES (v_other, 'live', 'B', 'Body', 'https://x.example', ARRAY[v_country], ARRAY['player'], now(), now() + interval '9 days', now(), now() - interval '1 day') RETURNING id INTO v_b;
  INSERT INTO brand_offers (brand_id, status, title, body, link_url, country_ids, roles, starts_at, ends_at, submitted_at, live_at)
  VALUES (v_other, 'live', 'Coaches only', 'Body', 'https://x.example', ARRAY[v_country], ARRAY['coach'], now(), now() + interval '9 days', now(), now()) RETURNING id INTO v_c;

  -- The brand: its own campaign only, a known kind, and Run again keeps it.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  UPDATE brand_offers SET needs_look_since = NULL;
  PERFORM set_brand_offer_kind(v_a, 'camp');
  IF (SELECT needs_look_since FROM brand_offers WHERE id = v_a) IS NULL THEN RAISE EXCEPTION 'FAIL: a new kind is not looked at'; END IF;
  IF (SELECT count(*) FROM get_my_brand_offer_kinds()) <> 1 THEN RAISE EXCEPTION 'FAIL: own kinds'; END IF;
  BEGIN PERFORM set_brand_offer_kind(v_b, 'camp'); RAISE EXCEPTION 'FAIL: wrote another brand''s'; EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN PERFORM set_brand_offer_kind(v_a, 'job'); RAISE EXCEPTION 'FAIL: took any kind'; EXCEPTION WHEN check_violation THEN NULL; END;
  v_c := duplicate_brand_offer(v_a);  -- on its own: in a WHERE it would run once per row
  SELECT o.kind INTO k FROM brand_offers o WHERE o.id = v_c;
  IF k IS DISTINCT FROM 'camp' THEN RAISE EXCEPTION 'FAIL: Run again lost the kind'; END IF;
  IF EXISTS (SELECT 1 FROM get_camps_and_brands(50)) THEN RAISE EXCEPTION 'FAIL: a brand reads campaigns'; END IF;
  -- An administrator corrects it from the review page: saved, and not back in the queue.
  UPDATE brand_offers SET needs_look_since = NULL WHERE id = v_a;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);
  PERFORM set_brand_offer_kind(v_a, 'scholarship');
  IF (SELECT o.kind IS DISTINCT FROM 'scholarship' OR o.needs_look_since IS NOT NULL FROM brand_offers o WHERE o.id = v_a) THEN RAISE EXCEPTION 'FAIL: the correction by an administrator'; END IF;

  -- The player: what is for them, newest first, shown ones last.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  IF (SELECT array_agg(title) FROM get_camps_and_brands(50)) <> ARRAY['B', 'A'] THEN RAISE EXCEPTION 'FAIL: the list %', (SELECT array_agg(title) FROM get_camps_and_brands(50)); END IF;
  INSERT INTO events (event_name, user_id, entity_type, entity_id, properties) VALUES ('brand_offer_impression', v_player, 'brand_offer', v_b, '{}');
  IF (SELECT array_agg(title) FROM get_camps_and_brands(50)) <> ARRAY['A', 'B'] THEN RAISE EXCEPTION 'FAIL: a shown one is not last'; END IF;
  PERFORM dismiss_brand_offer(v_b, 'hide_brand');
  IF (SELECT count(*) FROM get_camps_and_brands(50)) <> 1 THEN RAISE EXCEPTION 'FAIL: a hidden brand shows'; END IF;
  PERFORM undo_dismiss_brand_offer(v_b);
  IF (SELECT count(*) FROM get_camps_and_brands(50)) <> 2 THEN RAISE EXCEPTION 'FAIL: undo'; END IF;
  SET LOCAL session_replication_role = replica;
  UPDATE profiles SET is_blocked = true WHERE id = v_owner;
  IF EXISTS (SELECT 1 FROM get_camps_and_brands(50) WHERE title = 'A') THEN RAISE EXCEPTION 'FAIL: a blocked brand shows'; END IF;
  UPDATE profiles SET is_blocked = true WHERE id = v_player;
  SELECT count(*) INTO n FROM get_camps_and_brands(50);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: a blocked member reads %', n; END IF;

  DELETE FROM app_settings WHERE key = 'camps_page_enabled';
  IF camps_page_enabled() THEN RAISE EXCEPTION 'FAIL: on with no setting'; END IF;
  INSERT INTO app_settings (key, value) VALUES ('camps_page_enabled', 'true');
  IF NOT camps_page_enabled() THEN RAISE EXCEPTION 'FAIL: the switch'; END IF;
  RAISE NOTICE 'camps and brands: all ok';
END $t$;
ROLLBACK;
