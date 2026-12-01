-- =============================================================================
-- Photo variants: member photos stored at the sizes the app shows
-- =============================================================================
-- Founder request 2026-12-01: opening a member in Community must not wait for
-- the photo. Measured in production the same day: a photo's first request at
-- a size is resized on demand by Supabase (1.9 to 3.0 s for the full-screen
-- size, in the live app); once cached it takes 2 to 4 ms. A stored file needs
-- no resize.
--
-- This migration adds the server side:
--
--   1. Bucket `photo-variants` (public, written by service_role only). For an
--      object `<bucket>/<name>` the variants are
--        photo-variants/<bucket>/<name>/w200   grid tile, 1x screens
--        photo-variants/<bucket>/<name>/w400   grid tile, 2x screens
--        photo-variants/<bucket>/<name>/full   full screen (1440 x 2500 box)
--      Their bytes are what the render endpoint returns today for the same
--      preset, so pixels do not change. `full` is written last: its presence
--      means the set is complete.
--   2. photo_variant_failures: objects whose render failed, so a broken file
--      is retried three times and then left alone.
--   3. photo_variants_pending / photo_variants_orphans: what the
--      `photo-variants` edge function has to generate or remove. Variants are
--      regenerated when the source object was replaced (upsert) after them.
--   4. run_photo_variants() + cron every 10 minutes: calls the edge function
--      with the service-role bearer from Vault (same pattern as
--      run_storage_cleanup, 20260828170000). It backfills existing photos,
--      covers uploads from installed store builds, and retries failures.
--
-- A separate bucket keeps the nightly orphan sweep
-- (enqueue_orphaned_storage_objects) away from the variants: that sweep only
-- scans avatars, gallery, journey and role-covers. Clients never write here
-- and fall back to the render endpoint when a variant is missing, so this is
-- safe for every client build.
--
-- No existing function, trigger or policy is redefined.
-- Probe:    supabase/tests/security/photo_variants_acl.probe.sql
-- Rollback: supabase/rollbacks/20261202100000_photo_variants.down.sql
-- =============================================================================

-- ── 1. Bucket ────────────────────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public)
VALUES ('photo-variants', 'photo-variants', true)
ON CONFLICT (id) DO NOTHING;

-- ── 2. Failures (service-role only) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.photo_variant_failures (
  bucket_id   text        NOT NULL,
  object_name text        NOT NULL,
  attempts    integer     NOT NULL DEFAULT 1,
  last_error  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_id, object_name)
);
ALTER TABLE public.photo_variant_failures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.photo_variant_failures FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.photo_variant_failures TO service_role;

COMMENT ON TABLE public.photo_variant_failures IS
  'Objects whose photo variants could not be rendered. Service-role only; three attempts, then left alone until the object changes.';

-- ── 3. Work lists ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.photo_variants_pending(p_limit integer DEFAULT 24)
RETURNS TABLE (bucket_id text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.bucket_id, o.name
  FROM storage.objects o
  WHERE o.bucket_id IN ('avatars', 'gallery', 'club-media')
    AND lower(o.name) ~ '\.(jpe?g|png|webp)$'
    AND NOT EXISTS (
      SELECT 1 FROM storage.objects v
      WHERE v.bucket_id = 'photo-variants'
        AND v.name = o.bucket_id || '/' || o.name || '/full'
        AND v.created_at >= o.updated_at
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.photo_variant_failures f
      WHERE f.bucket_id = o.bucket_id AND f.object_name = o.name
        AND f.attempts >= 3 AND f.updated_at >= o.updated_at
    )
  ORDER BY o.created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 24), 200));
$$;
REVOKE ALL ON FUNCTION public.photo_variants_pending(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.photo_variants_pending(integer) TO service_role;

-- Variants whose source object is gone (photo deleted, account removed).
CREATE OR REPLACE FUNCTION public.photo_variants_orphans(p_limit integer DEFAULT 100)
RETURNS TABLE (name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.name
  FROM storage.objects v
  WHERE v.bucket_id = 'photo-variants'
    AND v.created_at < now() - interval '1 hour'
    AND NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = split_part(v.name, '/', 1)
        AND o.name = regexp_replace(substr(v.name, length(split_part(v.name, '/', 1)) + 2), '/[^/]+$', '')
    )
  LIMIT greatest(1, least(coalesce(p_limit, 100), 500));
$$;
REVOKE ALL ON FUNCTION public.photo_variants_orphans(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.photo_variants_orphans(integer) TO service_role;

-- ── 4. Scheduler ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.run_photo_variants()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  -- Nothing to do: do not wake the edge function.
  IF NOT EXISTS (SELECT 1 FROM public.photo_variants_pending(1))
     AND NOT EXISTS (SELECT 1 FROM public.photo_variants_orphans(1)) THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'supabase_project_url' ORDER BY created_at DESC LIMIT 1;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'supabase_service_role_key' ORDER BY created_at DESC LIMIT 1;
  IF v_url IS NULL OR v_key IS NULL THEN
    RAISE NOTICE 'photo-variants skipped: vault secrets supabase_project_url / supabase_service_role_key not set';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := rtrim(v_url, '/') || '/functions/v1/photo-variants',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body    := '{}'::jsonb,
    timeout_milliseconds := 140000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.run_photo_variants() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_photo_variants() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'photo_variants';
    PERFORM cron.schedule('photo_variants', '*/10 * * * *', 'SELECT public.run_photo_variants();');
  END IF;
END $$;
