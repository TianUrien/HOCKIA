-- ============================================================================
-- Device recording: one row per person, platform AND surface
-- ============================================================================
-- Found 2026-12-24 (design, confirmed in code): user_devices held one row per
-- (profile, platform), so the app and the browser on the same phone overwrote
-- each other's user agent and "installed web app" flag. The admin could not
-- tell app from browser.
--
-- Change: a nullable `surface` column ('app', 'browser', 'installed_web') and
-- the unique key widened to (profile, platform, surface). The client sends
-- the surface it knows for certain (native shell, standalone display mode,
-- or a plain browser tab).
--
-- INSTALLED APPS keep working unchanged: they call track_user_device with the
-- three arguments they always sent. The fourth has a default, so that call
-- resolves to this function and writes the row whose surface is NULL
-- ("not told"), exactly the row they wrote before. The server does not guess
-- a surface from the user agent: in-app browsers look like the native shell.
--
-- No data is rewritten: existing rows keep surface NULL.
--
-- The two client-side causes of missing devices (the "done" mark set on a
-- failed call, and the call made before the profile row exists) are fixed in
-- client/src/lib/trackUserDevice.ts and lib/auth.ts in the same change.
--
-- Rollback: supabase/rollbacks/20261224150000_device_recording_by_surface.down.sql
-- ============================================================================

ALTER TABLE public.user_devices
  ADD COLUMN IF NOT EXISTS surface text
    CHECK (surface IS NULL OR surface IN ('app', 'browser', 'installed_web'));

COMMENT ON COLUMN public.user_devices.surface IS
  'Where the member ran HOCKIA: app (native shell), browser, installed_web (standalone web app). NULL = an older client that does not say.';

ALTER TABLE public.user_devices
  DROP CONSTRAINT IF EXISTS user_devices_profile_id_platform_key;

CREATE UNIQUE INDEX IF NOT EXISTS user_devices_profile_platform_surface_key
  ON public.user_devices (profile_id, platform, (COALESCE(surface, '')));

-- The three-argument function is replaced by a four-argument one whose last
-- argument has a default. Dropping first avoids two overloads that a
-- three-argument call could not choose between.
DROP FUNCTION IF EXISTS public.track_user_device(text, text, boolean);

CREATE OR REPLACE FUNCTION public.track_user_device(
  p_platform TEXT,
  p_user_agent TEXT DEFAULT NULL,
  p_is_pwa BOOLEAN DEFAULT false,
  p_surface TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_surface TEXT := CASE WHEN p_surface IN ('app', 'browser', 'installed_web') THEN p_surface END;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO user_devices (profile_id, platform, surface, user_agent, is_pwa, last_seen_at)
  VALUES (v_uid, p_platform, v_surface, p_user_agent, p_is_pwa, now())
  ON CONFLICT (profile_id, platform, (COALESCE(surface, '')))
  DO UPDATE SET
    user_agent = EXCLUDED.user_agent,
    is_pwa = EXCLUDED.is_pwa,
    last_seen_at = now();

  UPDATE profiles
     SET last_platform = p_platform
   WHERE id = v_uid
     AND last_platform IS DISTINCT FROM p_platform;
END;
$$;

REVOKE ALL ON FUNCTION public.track_user_device(text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.track_user_device(text, text, boolean, text) TO authenticated;

-- Self-check: exactly one function by that name, callable by members.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'track_user_device') <> 1 THEN
    RAISE EXCEPTION 'track_user_device must have exactly one signature';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.track_user_device(text, text, boolean, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute track_user_device';
  END IF;
END $$;
