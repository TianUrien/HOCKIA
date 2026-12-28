-- Probe: an opportunity takes no contact email or phone (20261231100000) and the
-- stored ones are cleared in silence (20261231110000). Run against staging after
-- the first file and BEFORE the second, whose statement is repeated here. Rolled
-- back. Expected: every line ends in "ok".
BEGIN;
DO $t$
DECLARE
  o text := ''; v_club uuid; r uuid; r2 uuid; j jsonb; v_net bigint; v_notes bigint; v_feed bigint; v_at timestamptz; n int;
BEGIN
  SELECT p.id INTO v_club FROM profiles p WHERE p.role = 'club' AND p.onboarding_completed AND NOT coalesce(p.is_blocked, false) LIMIT 1;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_club, 'role', 'authenticated')::text, true);

  -- 1. an old app saves them: accepted, not kept
  INSERT INTO opportunities (club_id, opportunity_type, title, position, gender, location_city, location_country, status, contact_email, contact_phone)
  VALUES (v_club, 'player', 'probe', 'goalkeeper', 'Women', 'x', 'Spain', 'draft', 'probe@test.com', '+1 555') RETURNING id INTO r;
  UPDATE opportunities SET title = 'probe 2', contact_email = 'probe@test.com', contact_phone = '+1 555' WHERE id = r;
  SELECT to_jsonb(x) INTO j FROM opportunities x WHERE x.id = r;
  IF j->>'title' <> 'probe 2' OR NOT j ? 'contact_email' OR j->>'contact_email' IS NOT NULL OR j->>'contact_phone' IS NOT NULL THEN RAISE EXCEPTION 'FAIL: %', j; END IF;
  o := o || E'\nan old app saves without an error, nothing kept ok';

  -- 2. what was stored: an update leaves it for the clearing, which wakes nobody
  INSERT INTO opportunities (club_id, opportunity_type, title, position, gender, location_city, location_country, status)
  VALUES (v_club, 'player', 'probe reported', 'goalkeeper', 'Women', 'x', 'Spain', 'draft') RETURNING id INTO r2;
  ALTER TABLE opportunities DISABLE TRIGGER USER;
  UPDATE opportunities SET contact_email = 'probe@test.com', status = 'open', updated_at = now() - interval '3 days' WHERE id IN (r, r2);
  ALTER TABLE opportunities ENABLE TRIGGER USER;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO user_reports (reporter_id, target_id, content_type, content_id, reason, category, status)
  VALUES ((SELECT id FROM profiles WHERE id <> v_club LIMIT 1), v_club, 'opportunity', r2, 'probe', 'spam', 'pending');
  SELECT updated_at INTO v_at FROM opportunities WHERE id = r;
  SELECT count(*) INTO v_net FROM net.http_request_queue; SELECT count(*) INTO v_notes FROM profile_notifications; SELECT count(*) INTO v_feed FROM home_feed_items;
  ALTER TABLE public.opportunities DISABLE TRIGGER USER;
  UPDATE public.opportunities o SET contact_email = NULL, contact_phone = NULL
   WHERE (o.contact_email IS NOT NULL OR o.contact_phone IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.user_reports r WHERE r.content_type = 'opportunity' AND r.content_id = o.id AND r.status IN ('pending', 'reviewed'))
     AND NOT EXISTS (SELECT 1 FROM public.file_holds h WHERE h.subject = 'opportunity_cover' AND h.subject_id = o.id AND h.state IN ('holding', 'held', 'releasing', 'waiting'));
  ALTER TABLE public.opportunities ENABLE TRIGGER USER;
  SELECT count(*) INTO n FROM opportunities WHERE contact_email IS NOT NULL OR contact_phone IS NOT NULL;
  IF n <> 1 OR (SELECT contact_email FROM opportunities WHERE id = r2) IS NULL THEN RAISE EXCEPTION 'FAIL: left %', n; END IF;
  IF (SELECT updated_at FROM opportunities WHERE id = r) <> v_at THEN RAISE EXCEPTION 'FAIL: the date moved'; END IF;
  IF (SELECT count(*) FROM net.http_request_queue) <> v_net OR (SELECT count(*) FROM profile_notifications) <> v_notes OR (SELECT count(*) FROM home_feed_items) <> v_feed THEN RAISE EXCEPTION 'FAIL: it woke something'; END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'opportunities'::regclass AND NOT tgisinternal AND tgenabled <> 'O') THEN RAISE EXCEPTION 'FAIL: a trigger stayed off'; END IF;
  o := o || E'\ncleared in silence, an open report waits ok';

  -- 3. the takedown's copy does not carry them
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', (SELECT x.id FROM auth.users x WHERE (x.raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1), 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  PERFORM admin_takedown_content('opportunity_listing', r2);
  IF NOT EXISTS (SELECT 1 FROM content_takedowns WHERE content_id = r2 AND prior->'snapshot'->>'title' = 'probe reported') OR EXISTS (SELECT 1 FROM content_takedowns WHERE content_id = r2 AND prior::text ~ 'contact_|probe@test') THEN RAISE EXCEPTION 'FAIL: takedown copy'; END IF;
  o := o || E'\nthe takedown copy ok';
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
