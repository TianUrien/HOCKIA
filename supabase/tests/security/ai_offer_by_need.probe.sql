-- Probe for 20261220140000_ai_offer_by_need (the campaign under a Hockia AI
-- answer fits the question).
-- Staging only. One DO block ending in RAISE EXCEPTION: everything rolls back,
-- and the message carries PASS / FAIL with each check.
-- Fixtures (staging E2E accounts): brand owner's brand and an adult player.
DO $$
DECLARE
  v_brand uuid := 'ec3e0984-0a69-4c81-8424-3fcba566703e';
  v_player uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  v_pc integer;
  v_a uuid;
  n integer; b boolean;
  out text := ''; ok boolean := true;
BEGIN
  SELECT base_country_id INTO v_pc FROM public.profiles WHERE id = v_player;
  INSERT INTO public.brand_offers (brand_id, status, title, body, link_url, country_ids, roles, live_at)
  VALUES (v_brand, 'live', 'probe need', 'body', 'https://example.com/a', ARRAY[v_pc], ARRAY['player'], now())
  RETURNING id INTO v_a;

  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = 'public' AND p.proname = 'get_brand_offers_for_me';
  out := out || format('T1 functions with this name=%s (want 1); ', n); ok := ok AND n = 1;
  b := has_function_privilege('anon', 'public.get_brand_offers_for_me(integer, text)', 'EXECUTE');
  out := out || format('T2 anon may run=%s (want f); ', b); ok := ok AND NOT b;
  b := has_function_privilege('authenticated', 'public.get_brand_offers_for_me(integer, text)', 'EXECUTE');
  out := out || format('T3 member may run=%s (want t); ', b); ok := ok AND b;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_player, 'role', 'authenticated')::text, true);

  -- Old builds: p_limit alone, by position and by name. No need on the campaign.
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(10) o WHERE o.id = v_a;
  out := out || format('T4 p_limit alone, positional=%s (want 1); ', n); ok := ok AND n = 1;
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50) o WHERE o.id = v_a;
  out := out || format('T5 p_limit alone, named=%s (want 1); ', n); ok := ok AND n = 1;
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => NULL) o WHERE o.id = v_a;
  out := out || format('T6 both, need null=%s (want 1); ', n); ok := ok AND n = 1;

  -- No need set: never under an AI answer.
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'gear') o WHERE o.id = v_a;
  out := out || format('T7 campaign without need, asked gear=%s (want 0); ', n); ok := ok AND n = 0;

  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.brand_offers SET need = 'gear' WHERE id = v_a;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'gear') o WHERE o.id = v_a;
  out := out || format('T8 gear campaign, asked gear=%s (want 1); ', n); ok := ok AND n = 1;
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'moving_abroad') o;
  out := out || format('T9 asked moving_abroad, rows with another need=%s (want 0); ',
    (SELECT count(*) FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'moving_abroad') o JOIN public.brand_offers x ON x.id = o.id WHERE x.need IS DISTINCT FROM 'moving_abroad'));
  ok := ok AND (SELECT count(*) FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'moving_abroad') o JOIN public.brand_offers x ON x.id = o.id WHERE x.need IS DISTINCT FROM 'moving_abroad') = 0;
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(10) o WHERE o.id = v_a;
  out := out || format('T10 gear campaign, p_limit alone=%s (want 1); ', n); ok := ok AND n = 1;

  -- for_clubs and unknown words: nothing at all.
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.brand_offers SET need = 'for_clubs' WHERE id = v_a;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'for_clubs') o;
  out := out || format('T11 asked for_clubs, rows=%s (want 0); ', n); ok := ok AND n = 0;
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'sticks') o;
  out := out || format('T12 asked an unknown need, rows=%s (want 0); ', n); ok := ok AND n = 0;

  -- The fences still hold with a need.
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.brand_offers SET need = 'gear' WHERE id = v_a;
  UPDATE public.profiles SET is_blocked = true WHERE id = v_player;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'gear') o;
  out := out || format('T13 hidden member, asked gear, rows=%s (want 0); ', n); ok := ok AND n = 0;
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.profiles SET is_blocked = false WHERE id = v_player;
  UPDATE public.brand_offers SET status = 'draft' WHERE id = v_a;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'gear') o WHERE o.id = v_a;
  out := out || format('T14 draft, asked gear=%s (want 0); ', n); ok := ok AND n = 0;

  -- No session: nothing.
  PERFORM set_config('request.jwt.claims', '', true);
  SELECT count(*) INTO n FROM public.get_brand_offers_for_me(p_limit => 50, p_need => 'gear') o;
  out := out || format('T15 no session, rows=%s (want 0); ', n); ok := ok AND n = 0;

  RAISE EXCEPTION '% %', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, out;
END $$;
