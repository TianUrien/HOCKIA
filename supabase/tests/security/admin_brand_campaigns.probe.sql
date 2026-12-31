-- Probe: brand campaigns to look at (20270112100000). Run against staging after
-- the migration. Rolled back. Expected: "brand campaigns: all ok".
BEGIN;
DO $t$
DECLARE v_admin uuid; v_brand uuid; v_owner uuid; v_id uuid; a jsonb; c jsonb; v_country int; col text; fn text;
BEGIN
  FOREACH col IN ARRAY ARRAY['needs_look_since','looked_at','looked_by','taken_down_at','takedown_reason'] LOOP
    IF has_column_privilege('authenticated','public.brand_offers',col,'select') OR has_column_privilege('anon','public.brand_offers',col,'select')
       OR has_column_privilege('authenticated','public.brand_offers',col,'update') THEN RAISE EXCEPTION 'FAIL: members can touch %', col; END IF;
  END LOOP;
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('brand_offer_needs_look', 'brand_offers_to_look', 'brand_offer_look_reason') LOOP
    IF has_function_privilege('authenticated', fn, 'execute') OR has_function_privilege('anon', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: members can run %', fn; END IF;
  END LOOP;
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('admin_get_brand_campaign_alert', 'admin_get_brand_campaigns', 'admin_mark_brand_campaign_fine', 'admin_take_down_brand_offer') LOOP
    IF has_function_privilege('anon', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: a visitor can run %', fn; END IF;
  END LOOP;

  SELECT u.id INTO v_admin FROM auth.users u WHERE (u.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  SELECT b.id, b.profile_id INTO v_brand, v_owner FROM brands b JOIN profiles p ON p.id = b.profile_id
   WHERE b.slug <> 'hockia' AND brand_is_visible(b.id) AND b.profile_id <> v_admin LIMIT 1;
  IF v_admin IS NULL OR v_brand IS NULL THEN RAISE EXCEPTION 'FAIL: needs an administrator and a brand'; END IF;
  UPDATE profiles SET is_test_account = false WHERE id = v_owner;
  DELETE FROM brand_offers;
  SELECT id INTO v_country FROM countries WHERE code = 'BE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text, true);

  IF (admin_get_brand_campaign_alert()->>'waiting')::int <> 0 THEN RAISE EXCEPTION 'FAIL: something waits with no campaigns'; END IF;
  INSERT INTO brand_offers (brand_id, status, title, body, image_url, link_url, country_ids, roles, starts_at, ends_at, submitted_at, live_at)
  VALUES (v_brand, 'live', 'Probe', 'Body', 'https://x.example/a.jpg', 'https://x.example', ARRAY[v_country], ARRAY['player'], now(), now() + interval '14 days', now(), now()) RETURNING id INTO v_id;
  a := admin_get_brand_campaign_alert();
  IF (a->>'waiting')::int <> 1 OR a->'oldest'->>'why' <> 'new' THEN RAISE EXCEPTION 'FAIL: a new one %', a; END IF;
  c := admin_get_brand_campaigns();
  IF jsonb_array_length(c->'review') <> 1 OR c->'review'->0->'countries' <> '["BE"]'::jsonb OR NOT (c->'review'->0->>'first')::boolean THEN RAISE EXCEPTION 'FAIL: the list %', c; END IF;
  BEGIN PERFORM admin_mark_brand_campaign_fine(v_id, now() - interval '1 minute'); RAISE EXCEPTION 'FAIL: accepted an old version'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM admin_mark_brand_campaign_fine(v_id, (c->'review'->0->>'version')::timestamptz);
  PERFORM admin_mark_brand_campaign_fine(v_id, now());  -- a second tap
  UPDATE brand_offers SET status = 'paused' WHERE id = v_id;
  UPDATE brand_offers SET status = 'live' WHERE id = v_id;
  UPDATE brand_offers SET ends_at = now() + interval '10 days' WHERE id = v_id;
  IF (admin_get_brand_campaign_alert()->>'waiting')::int <> 0 THEN RAISE EXCEPTION 'FAIL: looked at, paused, resumed or moved, and still waiting'; END IF;
  UPDATE brand_offers SET country_ids = country_ids || (SELECT id FROM countries WHERE code = 'NL') WHERE id = v_id;
  a := admin_get_brand_campaign_alert();
  IF (a->>'waiting')::int <> 1 OR a->'oldest'->>'why' <> 'changed' THEN RAISE EXCEPTION 'FAIL: a change %', a; END IF;

  PERFORM admin_take_down_brand_offer(v_id, 'the reason');
  c := admin_get_brand_campaigns();
  IF jsonb_array_length(c->'down') <> 1 OR jsonb_array_length(c->'review') <> 0 OR c->'down'->0->>'takedown_reason' <> 'the reason' THEN RAISE EXCEPTION 'FAIL: taken down %', c; END IF;
  -- One transaction has one clock: put the look a moment before.
  UPDATE brand_offers SET looked_at = now() - interval '1 hour' WHERE id = v_id;
  UPDATE brand_offers SET status = 'live', review_note = NULL WHERE id = v_id;
  c := admin_get_brand_campaigns();
  IF c->'review'->0->>'why' <> 'again' OR c->'review'->0->>'takedown_reason' <> 'the reason' THEN RAISE EXCEPTION 'FAIL: published again %', c; END IF;

  UPDATE profiles SET is_test_account = true WHERE id = v_owner;
  IF (admin_get_brand_campaign_alert()->>'waiting')::int <> 0 THEN RAISE EXCEPTION 'FAIL: a test account counted'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  BEGIN PERFORM admin_get_brand_campaigns(); RAISE EXCEPTION 'FAIL: a brand read it'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Unauthorized%' THEN RAISE; END IF; END;
  RAISE NOTICE 'brand campaigns: all ok';
END $t$;
ROLLBACK;
