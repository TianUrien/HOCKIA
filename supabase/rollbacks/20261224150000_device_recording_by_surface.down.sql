-- Rollback for 20261224150000_device_recording_by_surface.sql
-- Rows written with a surface collapse back to one per (profile, platform):
-- the most recently seen row is kept. Run only if that loss is acceptable.
DROP FUNCTION IF EXISTS public.track_user_device(text, text, boolean, text);

DELETE FROM public.user_devices d
 USING public.user_devices newer
 WHERE newer.profile_id = d.profile_id AND newer.platform = d.platform
   AND (newer.last_seen_at, newer.id) > (d.last_seen_at, d.id);

DROP INDEX IF EXISTS public.user_devices_profile_platform_surface_key;
ALTER TABLE public.user_devices ADD CONSTRAINT user_devices_profile_id_platform_key UNIQUE (profile_id, platform);
ALTER TABLE public.user_devices DROP COLUMN IF EXISTS surface;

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

GRANT EXECUTE ON FUNCTION public.track_user_device(TEXT, TEXT, BOOLEAN) TO authenticated;

-- "Multi-platform" back to counting rows (equal to distinct platforms once
-- the rows are one per platform again).
DO $multi$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('admin_get_dashboard_stats', 'admin_get_device_users')
              AND p.prosrc LIKE '%platform) > 1%'
  LOOP
    EXECUTE replace(replace(pg_get_functiondef(r.oid),
      'HAVING COUNT(DISTINCT ud.platform) > 1', 'HAVING COUNT(*) > 1'),
      'HAVING COUNT(DISTINCT platform) > 1', 'HAVING COUNT(*) > 1');
  END LOOP;
END
$multi$;
