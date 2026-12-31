-- ============================================================================
-- Device recording: the app's own version
-- ============================================================================
-- Why (founder, 2026-12-31): before a feature opens that an installed app
-- shows badly (an application to play from a coach, for the two-roles work),
-- we need to count how many active clubs already run a given app version.
-- Nothing ties a member to an app version today: auth_attempts has a version
-- but no member, and only at sign-in.
--
-- Change: user_devices.app_version, sent by the native app with the call it
-- already makes once per app start. The web has no version (it is always the
-- latest), so its rows keep NULL.
--
-- Who can read it: the member's own session and a platform admin, through
-- the row policies user_devices already has. Never public. It is deleted
-- with the account like the rest of the row (profile_id ON DELETE CASCADE).
--
-- INSTALLED APPS keep working unchanged: they call track_user_device with
-- three or four named arguments. The fifth has a default, so those calls
-- resolve to this function. A row written by an app that does not send its
-- version gets NULL, which is the truth: "that opening did not say".
--
-- Rollback: supabase/rollbacks/20270123100000_device_app_version.down.sql
-- Probe:    supabase/tests/security/device_app_version.probe.sql
-- ============================================================================

ALTER TABLE public.user_devices
  ADD COLUMN IF NOT EXISTS app_version text;

ALTER TABLE public.user_devices
  DROP CONSTRAINT IF EXISTS user_devices_app_version_check;
ALTER TABLE public.user_devices
  ADD CONSTRAINT user_devices_app_version_check
  CHECK (app_version IS NULL OR app_version ~ '^[0-9]{1,4}(\.[0-9]{1,4}){1,3}$');

COMMENT ON COLUMN public.user_devices.app_version IS
  'Marketing version of the native app at its last opening on this row (e.g. 1.3.31). NULL = the web, or an app that does not send it.';

-- One signature only: dropping first avoids two overloads that a call with
-- fewer arguments could not choose between.
DROP FUNCTION IF EXISTS public.track_user_device(text, text, boolean, text);

CREATE OR REPLACE FUNCTION public.track_user_device(
  p_platform TEXT,
  p_user_agent TEXT DEFAULT NULL,
  p_is_pwa BOOLEAN DEFAULT false,
  p_surface TEXT DEFAULT NULL,
  p_app_version TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_surface TEXT := CASE WHEN p_surface IN ('app', 'browser', 'installed_web') THEN p_surface END;
  -- Only the native app has a version, and only a well-formed one is kept: a
  -- value that does not look like a version is dropped, never an error, so
  -- this call can not fail a session start.
  v_version TEXT := CASE
    WHEN p_surface = 'app' AND btrim(p_app_version) ~ '^[0-9]{1,4}(\.[0-9]{1,4}){1,3}$' THEN btrim(p_app_version)
  END;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO user_devices (profile_id, platform, surface, user_agent, is_pwa, app_version, last_seen_at)
  VALUES (v_uid, p_platform, v_surface, p_user_agent, p_is_pwa, v_version, now())
  ON CONFLICT (profile_id, platform, (COALESCE(surface, '')))
  DO UPDATE SET
    user_agent = EXCLUDED.user_agent,
    is_pwa = EXCLUDED.is_pwa,
    -- The last opening decides: an older app on the same row writes NULL.
    app_version = EXCLUDED.app_version,
    last_seen_at = now();

  UPDATE profiles
     SET last_platform = p_platform
   WHERE id = v_uid
     AND last_platform IS DISTINCT FROM p_platform;
END;
$$;

REVOKE ALL ON FUNCTION public.track_user_device(text, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.track_user_device(text, text, boolean, text, text) TO authenticated;

-- Self-check: exactly one function by that name, callable by members only.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'track_user_device') <> 1 THEN
    RAISE EXCEPTION 'track_user_device must have exactly one signature';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.track_user_device(text, text, boolean, text, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.track_user_device(text, text, boolean, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'track_user_device grants are not as expected';
  END IF;
END $$;
