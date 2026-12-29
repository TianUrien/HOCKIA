-- Probe: internal jobs closed to clients (20270117100000). Run against staging after
-- the migration. Rolled back. Expected: "internal jobs: all ok".
BEGIN;
DO $t$
DECLARE v_brand uuid; v_owner uuid; v_a uuid; v_b uuid; v_c uuid; v_other uuid; r jsonb; n int; fn text;
BEGIN
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('enqueue_application_digests', 'enqueue_application_status_emails', 'enqueue_message_digests', 'enqueue_onboarding_reminders', 'enqueue_profile_view_emails', 'enqueue_reference_reminders', 'send_profile_view_notifications', 'snapshot_product_health_score', 'snapshot_publisher_responsiveness')) <> 9 THEN RAISE EXCEPTION 'FAIL: not nine jobs'; END IF;
  FOR fn IN SELECT oid::regprocedure::text FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('enqueue_application_digests', 'enqueue_application_status_emails', 'enqueue_message_digests', 'enqueue_onboarding_reminders', 'enqueue_profile_view_emails', 'enqueue_reference_reminders', 'send_profile_view_notifications', 'snapshot_product_health_score', 'snapshot_publisher_responsiveness') LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: a client can run %', fn; END IF;
    IF NOT has_function_privilege('postgres', fn, 'execute') OR NOT has_function_privilege('service_role', fn, 'execute') THEN RAISE EXCEPTION 'FAIL: the scheduler cannot run %', fn; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM cron.job WHERE username <> 'postgres' AND command ~ 'enqueue_|send_profile_view|snapshot_p') THEN RAISE EXCEPTION 'FAIL: a job runs as someone else'; END IF;
  IF has_function_privilege('anon', 'public.get_brand_ambassadors(uuid, text, integer, integer)', 'execute') THEN RAISE EXCEPTION 'FAIL: a visitor can run the list'; END IF;

  SELECT b.id, b.profile_id INTO v_brand, v_owner FROM brands b WHERE brand_is_visible(b.id) ORDER BY b.created_at LIMIT 1;
  DELETE FROM brand_ambassadors WHERE brand_id = v_brand;
  SELECT x[1], x[2], x[3], x[4] INTO v_a, v_b, v_c, v_other FROM (SELECT array_agg(id) x FROM (
    SELECT p.id FROM profiles p WHERE p.role = 'player' AND p.id <> v_owner AND NOT profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since) ORDER BY p.created_at LIMIT 4) q) s;
  IF v_other IS NULL THEN RAISE EXCEPTION 'FAIL: not enough players'; END IF;
  INSERT INTO brand_ambassadors (brand_id, player_id, status) VALUES (v_brand, v_a, 'accepted'), (v_brand, v_b, 'pending'), (v_brand, v_c, 'accepted');
  UPDATE profiles SET is_blocked = true WHERE id = v_c;

  -- The brand sees its accepted and its pending, never the hidden one.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  r := get_brand_ambassadors(v_brand);
  IF (r->>'total')::int <> 2 OR jsonb_array_length(r->'ambassadors') <> 2 OR r::text LIKE '%' || v_c || '%' THEN RAISE EXCEPTION 'FAIL: the brand sees %', r->>'total'; END IF;
  IF (get_brand_ambassadors(v_brand, 'pending')->>'total')::int <> 1 THEN RAISE EXCEPTION 'FAIL: the pending filter'; END IF;
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM brand_ambassadors WHERE brand_id = v_brand AND status = 'pending';
  RESET ROLE;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: the brand lost its pending row'; END IF;

  -- The invited player sees the invitation; another member does not.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM brand_ambassadors WHERE brand_id = v_brand AND status = 'pending';
  RESET ROLE;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: the player lost the invitation'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  r := get_brand_ambassadors(v_brand);
  IF (r->>'total')::int <> 0 OR r->'ambassadors' <> '[]'::jsonb THEN RAISE EXCEPTION 'FAIL: another member sees the list'; END IF;
  SET LOCAL ROLE authenticated;
  SELECT count(*) FILTER (WHERE status = 'pending') * 10 + count(*) FILTER (WHERE player_id = v_a) INTO n FROM brand_ambassadors WHERE brand_id = v_brand;
  RESET ROLE;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: another member reads %', n; END IF;

  -- A visitor: the accepted one, in the table and on the public page.
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  SET LOCAL ROLE anon;
  SELECT count(*) FILTER (WHERE status = 'pending') * 10 + count(*) FILTER (WHERE player_id = v_a) INTO n FROM brand_ambassadors WHERE brand_id = v_brand;
  r := get_brand_ambassadors_public(v_brand);
  RESET ROLE;
  IF n <> 1 OR (r->>'total')::int <> 1 THEN RAISE EXCEPTION 'FAIL: a visitor reads % and %', n, r->>'total'; END IF;
  RAISE NOTICE 'internal jobs: all ok';
END $t$;
ROLLBACK;
