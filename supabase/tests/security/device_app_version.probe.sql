-- Probe for 20270123100000: the app's version on the device row.
-- Run on STAGING only via execute_sql, as one statement batch. One
-- transaction, rolled back by the final RAISE. Pass = the message is
--   "device app version: all ok".
BEGIN;
DO $probe$
DECLARE
  s uuid; other uuid; v text; n int; st text;
BEGIN
  SELECT id INTO s FROM public.profiles WHERE is_test_account IS TRUE ORDER BY created_at LIMIT 1;
  SELECT id INTO other FROM public.profiles WHERE is_test_account IS TRUE AND id <> s ORDER BY created_at LIMIT 1;
  IF s IS NULL OR other IS NULL THEN RAISE EXCEPTION 'FAIL: no test accounts to try on'; END IF;
  DELETE FROM public.user_devices WHERE profile_id IN (s, other);

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  -- The January app: five arguments.
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'a', p_is_pwa => false, p_surface => 'app', p_app_version => '1.3.31');
  -- The browser never has a version, even if one is sent.
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'b', p_is_pwa => false, p_surface => 'browser', p_app_version => '9.9.9');
  -- An app in the stores today: four arguments. Before that one: three.
  PERFORM public.track_user_device(p_platform => 'android', p_user_agent => 'c', p_is_pwa => false, p_surface => 'app');
  PERFORM public.track_user_device(p_platform => 'android', p_user_agent => 'd', p_is_pwa => false);
  RESET ROLE;

  SELECT app_version INTO v FROM public.user_devices WHERE profile_id = s AND platform = 'ios' AND surface = 'app';
  IF v IS DISTINCT FROM '1.3.31' THEN RAISE EXCEPTION 'FAIL: version not stored: %', v; END IF;
  SELECT count(*) INTO n FROM public.user_devices WHERE profile_id = s AND app_version IS NOT NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % rows carry a version, expected 1', n; END IF;
  SELECT count(*) INTO n FROM public.user_devices WHERE profile_id = s;
  IF n <> 4 THEN RAISE EXCEPTION 'FAIL: % rows, expected 4 (ios app, ios browser, android app, android not told)', n; END IF;

  -- A value that is not a version is dropped, and the call still records the opening.
  SET LOCAL ROLE authenticated;
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'e', p_is_pwa => false, p_surface => 'app', p_app_version => '<script>');
  RESET ROLE;
  SELECT app_version, user_agent INTO v, st FROM public.user_devices WHERE profile_id = s AND platform = 'ios' AND surface = 'app';
  IF v IS NOT NULL OR st <> 'e' THEN RAISE EXCEPTION 'FAIL: a bad version was kept or the opening was lost: % %', v, st; END IF;

  -- An update brings the version back, and an older app on the same row clears it.
  SET LOCAL ROLE authenticated;
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'f', p_is_pwa => false, p_surface => 'app', p_app_version => ' 1.3.32 ');
  RESET ROLE;
  SELECT app_version INTO v FROM public.user_devices WHERE profile_id = s AND platform = 'ios' AND surface = 'app';
  IF v IS DISTINCT FROM '1.3.32' THEN RAISE EXCEPTION 'FAIL: version not updated: %', v; END IF;
  SET LOCAL ROLE authenticated;
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'g', p_is_pwa => false, p_surface => 'app');
  RESET ROLE;
  SELECT app_version INTO v FROM public.user_devices WHERE profile_id = s AND platform = 'ios' AND surface = 'app';
  IF v IS NOT NULL THEN RAISE EXCEPTION 'FAIL: an app that does not send a version left the old one: %', v; END IF;

  -- The table itself refuses a malformed value written directly.
  BEGIN
    UPDATE public.user_devices SET app_version = 'one point three' WHERE profile_id = s;
    RAISE EXCEPTION 'FAIL: a malformed version was written directly';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Another member cannot read it; the owner can.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', other, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.user_devices WHERE profile_id = s;
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: another member reads % device rows', n; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.user_devices WHERE profile_id = s;
  RESET ROLE;
  IF n <> 4 THEN RAISE EXCEPTION 'FAIL: the owner reads % rows, expected 4', n; END IF;

  -- Signed out: refused.
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  BEGIN
    SET LOCAL ROLE anon;
    PERFORM public.track_user_device(p_platform => 'ios');
    RESET ROLE;
    RAISE EXCEPTION 'FAIL: signed-out call allowed';
  EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; END;
  SET LOCAL ROLE anon;
  SELECT count(*) INTO n FROM public.user_devices;
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: signed-out reads % device rows', n; END IF;
  PERFORM set_config('request.jwt.claims', '', true);

  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
       WHERE ns.nspname = 'public' AND p.proname = 'track_user_device') <> 1 THEN
    RAISE EXCEPTION 'FAIL: more than one track_user_device';
  END IF;

  RAISE EXCEPTION 'device app version: all ok';
END
$probe$;
ROLLBACK;
