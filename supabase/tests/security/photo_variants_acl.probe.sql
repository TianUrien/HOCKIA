-- Probe for 20261202100000: the photo-variants work lists, scheduler and
-- failures table are server-only, and the bucket is public-read.
-- Read-only (no fixtures); safe on staging and production via execute_sql.
-- Identities are switched with SET LOCAL ROLE; the final RAISE ends the transaction.

DO $probe$
DECLARE
  v_out text := '';
  r text;
  f text;
  v_ok boolean;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH f IN ARRAY ARRAY['public.photo_variants_pending(integer)', 'public.photo_variants_orphans(integer)', 'public.run_photo_variants()'] LOOP
      v_ok := NOT has_function_privilege(r, f, 'EXECUTE');
      v_out := v_out || E'\n' || format('%s A %s cannot execute %s', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END, r, f);
    END LOOP;
    v_ok := NOT has_table_privilege(r, 'public.photo_variant_failures', 'SELECT')
        AND NOT has_table_privilege(r, 'public.photo_variant_failures', 'INSERT');
    v_out := v_out || E'\n' || format('%s B %s cannot read or write photo_variant_failures', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END, r);
  END LOOP;

  v_ok := has_function_privilege('service_role', 'public.photo_variants_pending(integer)', 'EXECUTE')
      AND has_function_privilege('service_role', 'public.photo_variants_orphans(integer)', 'EXECUTE');
  v_out := v_out || E'\n' || format('%s C service_role can read the work lists', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  SELECT public INTO v_ok FROM storage.buckets WHERE id = 'photo-variants';
  v_out := v_out || E'\n' || format('%s D bucket photo-variants exists and is public', CASE WHEN v_ok IS TRUE THEN 'PASS' ELSE 'FAIL' END);

  SELECT count(*) = 0 INTO v_ok FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects'
     AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%photo-variants%';
  v_out := v_out || E'\n' || format('%s E no client write policy on the variants bucket', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  SELECT relrowsecurity INTO v_ok FROM pg_class WHERE oid = 'public.photo_variant_failures'::regclass;
  v_out := v_out || E'\n' || format('%s F RLS enabled on photo_variant_failures', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  RAISE EXCEPTION 'PROBE RESULTS:%', v_out;
END
$probe$;
