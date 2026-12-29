-- Probe: Home cards are read only through the server functions, and go with the
-- account. Run on staging after 20261231120000, everything is rolled back. The
-- test umpire goes inside it: the test player has too many usage events (8 s).
BEGIN;
DO $t$
DECLARE
  v_member constant uuid := '62ecea76-bf68-44c2-b7f8-487d69c7e5d0';
  v_other constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';
  v_id text := v_member::text; r text := ''; j jsonb; a uuid; b uuid; c uuid; d uuid; k uuid; n int;
BEGIN
  FOR n IN 1..2 LOOP
    IF has_table_privilege((ARRAY['anon','authenticated'])[n], 'public.home_feed_items', 'SELECT') OR has_table_privilege((ARRAY['anon','authenticated'])[n], 'public.home_feed_items', 'INSERT, UPDATE, DELETE') THEN RAISE EXCEPTION 'FAIL: the table is open'; END IF;
  END LOOP;
  IF NOT has_table_privilege('service_role', 'public.home_feed_items', 'SELECT') THEN RAISE EXCEPTION 'FAIL: the server lost it'; END IF;
  r := r || 'table closed; ';

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  j := public.get_home_feed_v2(10, 0, true, false);
  IF j IS NULL OR jsonb_typeof(j) <> 'object' THEN RAISE EXCEPTION 'FAIL: Home v2 %', j; END IF;
  j := public.get_home_feed(10, 0); IF j IS NULL THEN RAISE EXCEPTION 'FAIL: older Home'; END IF;
  j := public.get_market_moves(5); IF jsonb_typeof(j) <> 'array' THEN RAISE EXCEPTION 'FAIL: older moves'; END IF;
  r := r || 'the three readers answer; ';

  INSERT INTO home_feed_items (item_type, source_id, source_type, author_profile_id, metadata) VALUES ('open_to_play_confirmed', gen_random_uuid(), 'profile', v_member, jsonb_build_object('player_id', v_id, 'player_name', 'x')) RETURNING id INTO a;
  INSERT INTO home_feed_items (item_type, source_id, source_type, author_profile_id, metadata) VALUES ('reference_received', gen_random_uuid(), 'profile_reference', v_other, jsonb_build_object('profile_id', v_other, 'referee_id', v_id, 'referee_name', 'x')) RETURNING id INTO b;
  INSERT INTO home_feed_items (item_type, source_id, source_type, author_profile_id, metadata) VALUES ('open_to_play_confirmed', gen_random_uuid(), 'profile', v_other, jsonb_build_object('player_id', v_other, 'player_name', 'y')) RETURNING id INTO c;
  INSERT INTO home_feed_items (item_type, source_id, source_type, metadata) VALUES ('members_digest', gen_random_uuid(), 'digest', jsonb_build_object('member_ids', jsonb_build_array(v_id, v_other), 'week_start', '2020-01-06')) RETURNING id INTO d;
  INSERT INTO events (event_name, resolved_user_id) VALUES ('probe', v_member);
  INSERT INTO events (event_name, entity_type, entity_id) VALUES ('profile_view', 'profile', v_member);
  -- The older readers do not show a card whose author is gone.
  INSERT INTO home_feed_items (item_type, source_id, source_type, metadata, created_at) VALUES ('open_to_play_confirmed', gen_random_uuid(), 'profile', jsonb_build_object('player_id', gen_random_uuid(), 'player_name', 'gone'), now() + interval '1 day') RETURNING id INTO k;
  IF public.get_market_moves(20)::text LIKE '%' || k || '%' OR public.get_home_feed(20, 0)::text LIKE '%' || k || '%' THEN RAISE EXCEPTION 'FAIL: an older reader shows a card without its author'; END IF;
  IF public.get_market_moves(20)::text NOT LIKE '%' || c || '%' THEN RAISE EXCEPTION 'FAIL: the older reader lost a real card'; END IF;
  DELETE FROM home_feed_items WHERE id = k;
  r := r || 'older readers ok; ';
  -- The account's row goes; the parts of deletion that live elsewhere are not tried here.
  DELETE FROM profiles WHERE id = v_member;
  IF EXISTS (SELECT 1 FROM home_feed_items WHERE id IN (a, b)) THEN RAISE EXCEPTION 'FAIL: a card stayed'; END IF;
  IF EXISTS (SELECT 1 FROM home_feed_items WHERE metadata::text LIKE '%' || v_id || '%') THEN RAISE EXCEPTION 'FAIL: named somewhere: %', (SELECT string_agg(DISTINCT item_type, ',') FROM home_feed_items WHERE metadata::text LIKE '%' || v_id || '%'); END IF;
  IF NOT EXISTS (SELECT 1 FROM home_feed_items WHERE id = c) THEN RAISE EXCEPTION 'FAIL: another member lost a card'; END IF;
  IF (SELECT metadata->'member_ids' FROM home_feed_items WHERE id = d) IS DISTINCT FROM jsonb_build_array(v_other) THEN RAISE EXCEPTION 'FAIL: digest'; END IF;
  IF EXISTS (SELECT 1 FROM events WHERE resolved_user_id = v_member) THEN RAISE EXCEPTION 'FAIL: events'; END IF;
  IF EXISTS (SELECT 1 FROM events WHERE entity_type = 'profile' AND entity_id = v_member) THEN RAISE EXCEPTION 'FAIL: viewed profile'; END IF;
  IF EXISTS (SELECT 1 FROM user_pulse_items WHERE metadata->>'friend_id' = v_id) THEN RAISE EXCEPTION 'FAIL: reminders'; END IF;
  r := r || 'cards, digest, reminders and events cleaned; others kept; ';
  IF EXISTS (SELECT 1 FROM home_feed_items h WHERE h.deleted_at IS NULL AND h.item_type = 'open_to_play_confirmed' AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id::text = h.metadata->>'player_id')) THEN RAISE EXCEPTION 'FAIL: a card without its account is still up'; END IF;
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
ROLLBACK;
