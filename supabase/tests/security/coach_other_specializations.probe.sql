-- Probe for 20270122100000_coach_other_specializations.sql.
-- Run after the migration. It changes one coach and one non-coach profile
-- inside a transaction and rolls everything back. Pass = the last line
-- raised is "other specializations: all ok".
BEGIN;
DO $t$
DECLARE v_coach uuid; v_other uuid; v_list text[];
BEGIN
  IF NOT has_column_privilege('anon', 'public.profiles', 'coach_other_specializations', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.profiles', 'coach_other_specializations', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.profiles', 'coach_other_specializations', 'UPDATE')
     OR has_column_privilege('anon', 'public.profiles', 'coach_other_specializations', 'UPDATE') THEN
    RAISE EXCEPTION 'FAIL: column grants';
  END IF;
  IF has_function_privilege('authenticated', 'public.coach_other_specializations_tidy()', 'execute')
     OR has_function_privilege('anon', 'public.coach_other_specializations_tidy()', 'execute') THEN
    RAISE EXCEPTION 'FAIL: the trigger function can be called directly';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.profiles_self'::regclass
                    AND attname = 'coach_other_specializations' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'FAIL: profiles_self has no such column';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.profiles_self'::regclass
                    AND 'security_invoker=false' = ANY (reloptions) AND 'security_barrier=true' = ANY (reloptions)) THEN
    RAISE EXCEPTION 'FAIL: profiles_self options';
  END IF;
  -- The private columns stay private (20270118100000).
  IF has_column_privilege('authenticated', 'public.profiles', 'email', 'SELECT')
     OR has_column_privilege('authenticated', 'public.profiles', 'date_of_birth', 'SELECT')
     OR has_table_privilege('anon', 'public.profiles_self', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.profiles_self', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: private columns or view grants changed';
  END IF;
  IF EXISTS (SELECT 1 FROM profiles WHERE cardinality(coach_other_specializations) > 0) IS NULL THEN
    RAISE EXCEPTION 'FAIL: cannot read the column';
  END IF;

  SELECT id INTO v_coach FROM profiles WHERE role = 'coach' ORDER BY (is_test_account IS TRUE) DESC, created_at LIMIT 1;
  SELECT id INTO v_other FROM profiles WHERE role = 'player' ORDER BY (is_test_account IS TRUE) DESC, created_at LIMIT 1;
  IF v_coach IS NULL OR v_other IS NULL THEN RAISE EXCEPTION 'FAIL: no profiles to try on'; END IF;

  -- Stored in the profile's order, not the order tapped; repeats removed.
  UPDATE profiles SET coach_specialization = 'head_coach', coach_other_specializations = '{youth_coach,goalkeeper_coach,youth_coach}' WHERE id = v_coach;
  SELECT coach_other_specializations INTO v_list FROM profiles WHERE id = v_coach;
  IF v_list IS DISTINCT FROM '{goalkeeper_coach,youth_coach}'::text[] THEN RAISE EXCEPTION 'FAIL: order or repeats: %', v_list; END IF;

  -- An installed app changes only the main one, to one of the list: it leaves the list.
  UPDATE profiles SET coach_specialization = 'goalkeeper_coach' WHERE id = v_coach;
  SELECT coach_other_specializations INTO v_list FROM profiles WHERE id = v_coach;
  IF v_list IS DISTINCT FROM '{youth_coach}'::text[] THEN RAISE EXCEPTION 'FAIL: main one stayed in the list: %', v_list; END IF;

  -- The main one sent together with a list that contains it.
  UPDATE profiles SET coach_specialization = 'youth_coach', coach_other_specializations = '{youth_coach,head_coach}' WHERE id = v_coach;
  SELECT coach_other_specializations INTO v_list FROM profiles WHERE id = v_coach;
  IF v_list IS DISTINCT FROM '{head_coach}'::text[] THEN RAISE EXCEPTION 'FAIL: main one saved in the list: %', v_list; END IF;

  -- Three, 'other' and an unknown value are refused.
  BEGIN
    UPDATE profiles SET coach_other_specializations = '{head_coach,assistant_coach,goalkeeper_coach}' WHERE id = v_coach;
    RAISE EXCEPTION 'FAIL: three were saved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE profiles SET coach_other_specializations = '{other}' WHERE id = v_coach;
    RAISE EXCEPTION 'FAIL: other was saved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE profiles SET coach_other_specializations = '{video_analyst}' WHERE id = v_coach;
    RAISE EXCEPTION 'FAIL: an unknown value was saved';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- "Other" as the main one keeps the list.
  UPDATE profiles SET coach_specialization = 'other', coach_specialization_custom = 'Video coach', coach_other_specializations = '{head_coach}' WHERE id = v_coach;
  SELECT coach_other_specializations INTO v_list FROM profiles WHERE id = v_coach;
  IF v_list IS DISTINCT FROM '{head_coach}'::text[] THEN RAISE EXCEPTION 'FAIL: list lost with Other: %', v_list; END IF;

  -- An installed app clears the main one: the list empties and the save goes through.
  UPDATE profiles SET coach_specialization = NULL, coach_specialization_custom = NULL WHERE id = v_coach;
  SELECT coach_other_specializations INTO v_list FROM profiles WHERE id = v_coach;
  IF cardinality(v_list) <> 0 THEN RAISE EXCEPTION 'FAIL: list kept with no main one: %', v_list; END IF;
  -- No main one: a list sent anyway is emptied, and null reads as empty.
  UPDATE profiles SET coach_other_specializations = '{head_coach}' WHERE id = v_coach;
  UPDATE profiles SET coach_other_specializations = NULL WHERE id = v_coach;
  SELECT coach_other_specializations INTO v_list FROM profiles WHERE id = v_coach;
  IF v_list IS NULL OR cardinality(v_list) <> 0 THEN RAISE EXCEPTION 'FAIL: list with no main one: %', v_list; END IF;

  -- Somebody who is not a coach never holds one.
  UPDATE profiles SET coach_other_specializations = '{head_coach}' WHERE id = v_other;
  SELECT coach_other_specializations INTO v_list FROM profiles WHERE id = v_other;
  IF cardinality(v_list) <> 0 THEN RAISE EXCEPTION 'FAIL: a player holds specialities: %', v_list; END IF;

  RAISE EXCEPTION 'other specializations: all ok';
END;
$t$;
ROLLBACK;
