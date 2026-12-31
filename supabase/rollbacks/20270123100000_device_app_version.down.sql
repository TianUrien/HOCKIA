-- Rollback for 20270123100000_device_app_version.sql
-- The four-argument function comes back first (an app that sends its version
-- then gets PGRST202 and falls back by itself), then the column goes.
DROP FUNCTION IF EXISTS public.track_user_device(text, text, boolean, text, text);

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

ALTER TABLE public.user_devices DROP CONSTRAINT IF EXISTS user_devices_app_version_check;
ALTER TABLE public.user_devices DROP COLUMN IF EXISTS app_version;
