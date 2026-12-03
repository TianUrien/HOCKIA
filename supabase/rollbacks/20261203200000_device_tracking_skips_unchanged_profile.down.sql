-- Rollback for 20261203200000_device_tracking_skips_unchanged_profile.sql:
-- restores track_user_device() as left by 202603210100 (the profiles row is
-- rewritten on every call, whether or not the platform changed).

CREATE OR REPLACE FUNCTION public.track_user_device(
  p_platform TEXT,
  p_user_agent TEXT DEFAULT NULL,
  p_is_pwa BOOLEAN DEFAULT false
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO user_devices (profile_id, platform, user_agent, is_pwa, last_seen_at)
  VALUES (v_uid, p_platform, p_user_agent, p_is_pwa, now())
  ON CONFLICT (profile_id, platform)
  DO UPDATE SET
    user_agent = EXCLUDED.user_agent,
    is_pwa = EXCLUDED.is_pwa,
    last_seen_at = now();

  UPDATE profiles SET last_platform = p_platform WHERE id = v_uid;
END;
$$;
