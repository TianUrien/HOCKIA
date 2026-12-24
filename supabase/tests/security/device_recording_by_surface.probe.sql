-- Probe for 20261224150000: device recording by surface.
-- Run on STAGING only via execute_sql, as one statement batch. One
-- transaction, rolled back by the final RAISE.
--
-- Expected:
--   rows: android/not told (a surface the server does not know),
--         ios/not told=old-app-again (an installed app's three-argument call,
--         upserted, not duplicated), ios/app=ua-app-2 (upserted),
--         ios/browser, ios/installed_web
--   no profile yet: error 23503      signed-out: refused 42501
--   signatures=1

BEGIN;
DO $probe$
DECLARE
  s constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade';  -- staging: Signup Player
  ghost constant uuid := gen_random_uuid();
  r text := ''; msg text; st text;
BEGIN
  DELETE FROM public.user_devices WHERE profile_id = s;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', s, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'old-app', p_is_pwa => false);
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'old-app-again', p_is_pwa => false);
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'ua-app', p_is_pwa => false, p_surface => 'app');
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'ua-browser', p_is_pwa => false, p_surface => 'browser');
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'ua-pwa', p_is_pwa => true, p_surface => 'installed_web');
  PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'ua-app-2', p_is_pwa => false, p_surface => 'app');
  PERFORM public.track_user_device(p_platform => 'android', p_user_agent => 'ua-odd', p_is_pwa => false, p_surface => 'smart-fridge');
  RESET ROLE;
  SELECT string_agg(platform || '/' || coalesce(surface, 'not told') || '=' || user_agent, ', ' ORDER BY platform, surface NULLS FIRST) INTO msg FROM public.user_devices WHERE profile_id = s;
  r := r || 'rows: ' || msg || '; ';

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ghost, 'role', 'authenticated')::text, true);
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.track_user_device(p_platform => 'ios', p_user_agent => 'x', p_is_pwa => false, p_surface => 'app');
    RESET ROLE;
    r := r || 'no profile yet: accepted (FAIL); ';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
    RESET ROLE;
    r := r || 'no profile yet: error ' || st || '; ';
  END;

  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  BEGIN
    SET LOCAL ROLE anon;
    PERFORM public.track_user_device(p_platform => 'ios');
    RESET ROLE;
    r := r || 'signed-out: allowed (FAIL); ';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE;
    RESET ROLE;
    r := r || 'signed-out: refused ' || st || '; ';
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  r := r || 'signatures=' || (SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace WHERE ns.nspname = 'public' AND p.proname = 'track_user_device');
  RAISE EXCEPTION 'PROBE RESULTS: %', r;
END
$probe$;
