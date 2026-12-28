-- Probe for 20261224120000: a player, coach or umpire past the birth date
-- deadline also leaves the lists that other members read, and comes back when
-- the date is given. Run on STAGING only (fixture ids are the E2E accounts
-- there) via execute_sql, as one statement batch. Identities are switched with
-- request.jwt.claims and SET LOCAL ROLE. One transaction, rolled back by the
-- final RAISE.
--
-- Expected:
--   0 functions      "still on the looser rule" = only the ones the migration
--                    leaves alone on purpose (22 on staging on 2026-12-24,
--                    which includes the staging-only connector functions)
--   1 day 15         member: chats subject=0, connections subject=0,
--                    removed-for-spam note=false, the smoke line "ran";
--                    owner: own chats=1; admin: one application fewer than in
--                    step 2
--   2 date given     member: chats subject=1, connections subject=1,
--                    removed-for-spam note=false
-- Any "ERROR ..." value is a failure.

BEGIN;
CREATE TEMP TABLE proof_r (k text, v text) ON COMMIT DROP;
GRANT ALL ON proof_r TO anon, authenticated;
CREATE FUNCTION pg_temp.measure(p_tag text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade';
  other constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';
  club constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';
  adm uuid; n int; t int; e text; j jsonb; b boolean;
BEGIN
  SELECT id INTO adm FROM auth.users WHERE (raw_app_meta_data->>'is_admin')::boolean IS TRUE LIMIT 1;
  -- another member
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', other, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    SELECT count(*) FILTER (WHERE other_participant_id = s), count(*) INTO n, t FROM public.get_user_conversations(other);
    INSERT INTO proof_r VALUES (p_tag || ' member', format('a chats: subject=%s total=%s', n, t));
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' member', 'a chats ERROR ' || left(SQLERRM, 110)); END;
  BEGIN
    SELECT count(*) FILTER (WHERE id = s), count(*) INTO n, t FROM public.get_profile_connections(other, NULL, NULL, 200, 0);
    INSERT INTO proof_r VALUES (p_tag || ' member', format('b connections: subject=%s total=%s', n, t));
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' member', 'b connections ERROR ' || left(SQLERRM, 110)); END;
  BEGIN
    b := public.is_removed_account(s);
    INSERT INTO proof_r VALUES (p_tag || ' member', 'c removed-for-spam note=' || b);
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' member', 'c removed note ERROR ' || left(SQLERRM, 110)); END;
  BEGIN
    j := public.get_home_feed_v2(); j := public.search_content('a'); PERFORM * FROM public.get_my_profile_viewers();
    PERFORM * FROM public.get_profile_references(other); j := public.get_profile_posts(other);
    PERFORM * FROM public.get_friends_in_common(ARRAY[club]);
    INSERT INTO proof_r VALUES (p_tag || ' member', 'd feed, search, viewers, references, posts, friends in common: ran');
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' member', 'd smoke ERROR ' || left(SQLERRM, 110)); END;
  EXECUTE 'RESET ROLE';
  -- the owner
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', s, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    SELECT count(*) INTO n FROM public.get_user_conversations(s);
    INSERT INTO proof_r VALUES (p_tag || ' owner', 'own chats=' || n);
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' owner', 'own chats ERROR ' || left(SQLERRM, 110)); END;
  EXECUTE 'RESET ROLE';
  -- the publisher
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', club, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    j := public.get_my_roles_health();
    INSERT INTO proof_r VALUES (p_tag || ' publisher', 'roles health: ' || left(j::text, 110));
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' publisher', 'roles health ERROR ' || left(SQLERRM, 110)); END;
  EXECUTE 'RESET ROLE';
  -- admin
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', adm, 'role', 'authenticated', 'app_metadata', jsonb_build_object('is_admin', true))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    SELECT coalesce(sum(application_count), 0) INTO n FROM public.admin_get_application_status_breakdown();
    INSERT INTO proof_r VALUES (p_tag || ' admin', 'applications counted=' || n);
  EXCEPTION WHEN OTHERS THEN INSERT INTO proof_r VALUES (p_tag || ' admin', 'breakdown ERROR ' || left(SQLERRM, 110)); END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END $f$;

DO $t$
DECLARE s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade'; other constant uuid := '7b79617d-8968-4bd4-a6bc-19a3eb5f807a';
  opp constant uuid := '7a09ddbd-b23e-4c00-82c3-80aab9f09e52'; v_conv uuid := gen_random_uuid();
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.profiles SET date_of_birth = NULL, dob_required_since = now() - interval '15 days',
         is_test_account = false, onboarding_completed = true, is_blocked = false, frozen_minor_at = NULL WHERE id = s;
  INSERT INTO public.opportunity_applications (opportunity_id, applicant_id)
    SELECT opp, s WHERE NOT EXISTS (SELECT 1 FROM public.opportunity_applications WHERE opportunity_id = opp AND applicant_id = s);
  INSERT INTO public.conversations (id, participant_one_id, participant_two_id, last_message_at) VALUES (v_conv, least(s, other), greatest(s, other), now());
  INSERT INTO public.messages (conversation_id, sender_id, content) VALUES (v_conv, s, 'probe');
  INSERT INTO public.profile_friendships (user_one, user_two, requester_id, status, accepted_at) VALUES (least(s, other), greatest(s, other), s, 'accepted', now());
  SET LOCAL session_replication_role = origin;
END $t$;

DO $t$
DECLARE s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade'; r text; n int;
BEGIN
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace WHERE ns.nspname = 'public' AND p.prosrc LIKE '%profile_is_hidden%' AND p.proname NOT IN ('profile_is_hidden','profile_is_uncontactable');
  INSERT INTO proof_r VALUES ('0 functions', 'still on the looser rule=' || n);
  PERFORM pg_temp.measure('1 day 15, past the deadline');
  UPDATE public.profiles SET date_of_birth = DATE '1995-05-05', dob_required_since = NULL WHERE id = s;
  PERFORM pg_temp.measure('2 date given');
  SELECT string_agg(k || ': ' || v, ' | ' ORDER BY k, v) INTO r FROM proof_r;
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END $t$;
