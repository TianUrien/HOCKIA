-- Rollback for 20261202100000_photo_variants.sql: removes the scheduler, the
-- work-list functions and the failures table.
--
-- The `photo-variants` bucket and its objects are left in place on purpose:
-- Supabase forbids deleting storage rows from SQL, and clients that already
-- point at stored variants keep working while the bucket exists. To remove
-- them, empty the bucket through the Storage API (dashboard or CLI) and then
-- delete it. Clients fall back to the render endpoint when a variant is
-- missing.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'photo_variants';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.run_photo_variants();
DROP FUNCTION IF EXISTS public.photo_variants_orphans(integer);
DROP FUNCTION IF EXISTS public.photo_variants_pending(integer);
DROP TABLE IF EXISTS public.photo_variant_failures;
