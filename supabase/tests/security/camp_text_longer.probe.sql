-- Probe: a longer text for camps and scholarships (20270116100000). Run against
-- staging after the migration. Rolled back. Expected: "camp text: all ok".
BEGIN;
DO $t$
DECLARE v_owner uuid; v_brand uuid; v_id uuid; v_country int; long text := repeat('a', 600); mid text := repeat('b', 300); fn text; k text;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('save_brand_offer', 'brand_offer_problem') LOOP
    IF has_function_privilege('anon', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: a visitor can run %', fn; END IF;
    IF NOT has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: members cannot run %', fn; END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc WHERE proname = 'save_brand_offer') <> 1 THEN RAISE EXCEPTION 'FAIL: two save_brand_offer'; END IF;
  SELECT b.id, b.profile_id INTO v_brand, v_owner FROM brands b WHERE brand_is_visible(b.id) ORDER BY b.created_at LIMIT 1;
  SELECT id INTO v_country FROM countries ORDER BY id LIMIT 1;
  DELETE FROM brand_offers WHERE brand_id = v_brand;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  -- A draft holds a pasted text up to 2,000, and no more.
  v_id := save_brand_offer(NULL, 'Pasted', repeat('p', 2000), NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, NULL, false, false, '{}', '', '', 'ask');
  IF (SELECT char_length(body) <> 2000 OR status <> 'draft' FROM brand_offers WHERE id = v_id) THEN RAISE EXCEPTION 'FAIL: the pasted draft'; END IF;
  BEGIN PERFORM save_brand_offer(v_id, 'Pasted', repeat('p', 2001), NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, NULL, false, false, '{}', '', '', 'ask'); RAISE EXCEPTION 'FAIL: 2001'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- A draft holds it before the kind is known; without a kind it cannot go live.
  v_id := save_brand_offer(NULL, 'Camp', long, NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, now() + interval '9 days', false, false, '{}', '', '', 'ask');
  BEGIN
    PERFORM save_brand_offer(v_id, 'Camp', long, NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, now() + interval '9 days', true, false, '{}', '', '', 'ask');
    RAISE EXCEPTION 'FAIL: a brand went live with 600';
  EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'invalid_offer: body' THEN RAISE; END IF; END;
  FOREACH k IN ARRAY ARRAY['camp', 'scholarship', 'scholarship_advice'] LOOP
    PERFORM set_brand_offer_kind(v_id, k);
    PERFORM save_brand_offer(v_id, 'Camp', long, NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, now() + interval '9 days', true, false, '{}', '', '', 'ask');
  END LOOP;
  IF (SELECT status <> 'live' OR char_length(body) <> 600 OR kind <> 'scholarship_advice' FROM brand_offers WHERE id = v_id) THEN RAISE EXCEPTION 'FAIL: not live with its text and kind'; END IF;
  -- An installed app does not send the objective: the campaign keeps its kind and its limit.
  PERFORM save_brand_offer(v_id, 'Camp', mid, NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, now() + interval '9 days', true);
  -- 601 never; 141 not for a brand's own products, nor for an ambassador search of any kind.
  BEGIN PERFORM save_brand_offer(v_id, 'Camp', long || 'a', NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, now() + interval '9 days', true, false, '{}', '', '', 'ask'); RAISE EXCEPTION 'FAIL: 601'; EXCEPTION WHEN check_violation THEN NULL; END;
  IF brand_offer_problem(jsonb_build_object('title', 'x', 'body', repeat('a', 141), 'kind', 'camp', 'objective', 'ambassador')) IS DISTINCT FROM 'body'
     OR brand_offer_problem(jsonb_build_object('title', 'x', 'body', repeat('a', 141))) IS DISTINCT FROM 'body'
     OR brand_offer_problem(jsonb_build_object('title', 'x', 'body', repeat('a', 140))) = 'body'
     OR brand_offer_problem(jsonb_build_object('title', 'x', 'body', repeat('a', 141), 'kind', 'camp')) = 'body' THEN RAISE EXCEPTION 'FAIL: the limits'; END IF;
  -- An administrator corrects a long camp to a brand: the text stays; the brand shortens it at its next change.
  PERFORM set_brand_offer_kind(v_id, NULL);
  BEGIN PERFORM save_brand_offer(v_id, 'Camp', mid, NULL, NULL, ARRAY[v_country], NULL, ARRAY['player'], NULL, now() + interval '9 days', true, false, '{}', '', '', 'ask'); RAISE EXCEPTION 'FAIL: a brand kept 300'; EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 'camp text: all ok';
END $t$;
ROLLBACK;
