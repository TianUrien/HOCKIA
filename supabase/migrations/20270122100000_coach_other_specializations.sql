-- A coach can show up to two more specialities next to the main one
-- (a coach's feedback; founder 2026-12-30; design: coach-feedback-final-spec B).
--
-- profiles.coach_other_specializations: a list of at most 2 known values,
-- never the main one and never 'other'. Shown on the profile as a second
-- line ("Also: goalkeepers, youth"). Nothing ranks, filters or matches on it.
--
-- Installed apps do not know the column. They can still change or clear the
-- main speciality: the trigger takes the new main one out of the list, and
-- empties the list when there is no main one, so their save never fails on
-- the check below. The trigger also removes repeats and keeps a fixed order,
-- so the profile reads the same whatever order they were tapped in.
--
-- Readable like coach_specialization (anon and authenticated); written by
-- the owner through the same row policy. profiles_self gets the column and
-- keeps running as its owner (20261209100000): the guard at the end stops
-- the migration if that option were lost, because members would then lose
-- the read of their own private columns (20270118100000).
--
-- Rollback: supabase/rollbacks/20270122100000_coach_other_specializations.down.sql
-- Probe: supabase/tests/security/coach_other_specializations.probe.sql

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS coach_other_specializations text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.profiles.coach_other_specializations IS
  'Up to 2 more coach specialities, shown after the main one. Known values only, never the main one nor ''other''. Kept tidy by coach_other_specializations_tidy.';

CREATE OR REPLACE FUNCTION public.coach_other_specializations_tidy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  -- The order the profile shows them in.
  c_order CONSTANT text[] := ARRAY['head_coach', 'assistant_coach', 'goalkeeper_coach', 'youth_coach',
                                   'strength_conditioning', 'performance_analyst', 'sports_scientist'];
BEGIN
  IF NEW.role IS DISTINCT FROM 'coach' OR NEW.coach_specialization IS NULL
     OR NEW.coach_other_specializations IS NULL THEN
    NEW.coach_other_specializations := '{}';
    RETURN NEW;
  END IF;
  -- Unknown values are kept here on purpose: the check refuses them, so a
  -- client bug shows instead of being swallowed.
  NEW.coach_other_specializations := COALESCE((
    SELECT array_agg(d.v ORDER BY array_position(c_order, d.v) NULLS LAST, d.v)
      FROM (SELECT DISTINCT u.v FROM unnest(NEW.coach_other_specializations) AS u(v)) AS d
     WHERE d.v IS DISTINCT FROM NEW.coach_specialization), '{}');
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.coach_other_specializations_tidy() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS coach_other_specializations_tidy ON public.profiles;
CREATE TRIGGER coach_other_specializations_tidy
  BEFORE INSERT OR UPDATE OF coach_specialization, coach_other_specializations ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.coach_other_specializations_tidy();

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_coach_other_specializations_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_coach_other_specializations_check CHECK (
    cardinality(coach_other_specializations) <= 2
    AND coach_other_specializations <@ ARRAY['head_coach', 'assistant_coach', 'goalkeeper_coach', 'youth_coach',
                                             'strength_conditioning', 'performance_analyst', 'sports_scientist']::text[]
    AND (cardinality(coach_other_specializations) = 0
         OR (coach_specialization IS NOT NULL AND NOT (coach_specialization = ANY (coach_other_specializations))))
  );

GRANT SELECT (coach_other_specializations) ON public.profiles TO anon, authenticated;
GRANT INSERT (coach_other_specializations), UPDATE (coach_other_specializations) ON public.profiles TO authenticated;

DO $view$
DECLARE
  v_cols text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute
                  WHERE attrelid = 'public.profiles_self'::regclass
                    AND attname = 'coach_other_specializations' AND NOT attisdropped) THEN
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO v_cols
      FROM pg_attribute
     WHERE attrelid = 'public.profiles_self'::regclass AND attnum > 0 AND NOT attisdropped;
    -- security_invoker = false: the view runs as its owner (20261209100000).
    EXECUTE format(
      'CREATE OR REPLACE VIEW public.profiles_self WITH (security_barrier = true, security_invoker = false) AS '
      'SELECT %s, coach_other_specializations FROM public.profiles WHERE id = (SELECT auth.uid())',
      v_cols);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.profiles_self'::regclass
                    AND 'security_invoker=false' = ANY (reloptions) AND 'security_barrier=true' = ANY (reloptions)) THEN
    RAISE EXCEPTION 'profiles_self lost its options: members would lose their own profile';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.profiles_self', 'SELECT')
     OR has_table_privilege('anon', 'public.profiles_self', 'SELECT') THEN
    RAISE EXCEPTION 'profiles_self grants changed';
  END IF;
END
$view$;
