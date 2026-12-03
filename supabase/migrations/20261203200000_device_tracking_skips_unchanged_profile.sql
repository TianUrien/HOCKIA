-- Device tracking: stop rewriting the profile row when the platform is unchanged.
--
-- track_user_device() runs once per browser session, at the same moment as
-- touch_profile_activity(). Both UPDATE the caller's own profiles row, so one
-- waits for the other's row lock, and every UPDATE of profiles runs the
-- table's 26 update triggers even when only last_platform is set to the value
-- it already has. On 2026-12-03 17:52 UTC, during the hourly email and push
-- batches, those waits reached 1.6 to 6.7 s and one track_user_device() call
-- hit the 8 s statement timeout (a 500 the client swallows).
--
-- The only change: the profiles UPDATE now carries
-- `AND last_platform IS DISTINCT FROM p_platform`, so it writes only on a
-- member's first session or when they switch platform. The user_devices
-- upsert is untouched (its own table, no contention with profiles).
--
-- Same signature, return type and grants, so every installed client keeps
-- working unchanged. Body otherwise copied from 202603210100.
--
-- Rollback: supabase/rollbacks/20261203200000_device_tracking_skips_unchanged_profile.down.sql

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

  UPDATE profiles
     SET last_platform = p_platform
   WHERE id = v_uid
     AND last_platform IS DISTINCT FROM p_platform;
END;
$$;
