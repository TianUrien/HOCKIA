-- Rollback for 20270122100000_coach_other_specializations.sql.
-- Roll the web and the apps back first if a released build reads or writes
-- coach_other_specializations (a select list or an update naming the column
-- would fail). The coaches' extra specialities are lost.
-- 1. profiles_self without the column (recreated as its owner; grants kept).
-- 2. Drop the trigger, its function, the check, the grants and the column.

DO $view$
DECLARE
  v_cols text;
  v_grants text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.profiles_self'::regclass
                AND attname = 'coach_other_specializations' AND NOT attisdropped) THEN
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO v_cols
      FROM pg_attribute
     WHERE attrelid = 'public.profiles_self'::regclass AND attnum > 0 AND NOT attisdropped
       AND attname <> 'coach_other_specializations';
    SELECT string_agg(format('GRANT %s ON public.profiles_self TO %I', privilege_type, grantee), '; ')
      INTO v_grants
      FROM information_schema.role_table_grants
     WHERE table_schema = 'public' AND table_name = 'profiles_self';
    EXECUTE 'DROP VIEW public.profiles_self';
    EXECUTE format(
      'CREATE VIEW public.profiles_self WITH (security_barrier = true, security_invoker = false) AS '
      'SELECT %s FROM public.profiles WHERE id = (SELECT auth.uid())',
      v_cols);
    -- A new view grants its owner's defaults: start from nothing, then put back what was there.
    EXECUTE 'REVOKE ALL ON public.profiles_self FROM PUBLIC, anon, authenticated';
    IF v_grants IS NOT NULL THEN EXECUTE v_grants; END IF;
  END IF;
END
$view$;

DROP TRIGGER IF EXISTS coach_other_specializations_tidy ON public.profiles;
DROP FUNCTION IF EXISTS public.coach_other_specializations_tidy();
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_coach_other_specializations_check;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS coach_other_specializations;
