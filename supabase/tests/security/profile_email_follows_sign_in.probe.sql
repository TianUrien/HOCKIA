-- The profile gets the account's new email; a clash never blocks the change; no
-- member can call the function. Leaves nothing behind.
BEGIN;
DO $t$
DECLARE
  o text := '';
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  v_before timestamptz;
BEGIN
  INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    SELECT x.id, 'authenticated', 'authenticated', x.email, '{}', '{}', now(), now()
      FROM (VALUES (a, 'probe-old@example.test'), (b, NULL), (c, 'probe-third@example.test')) x(id, email);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  PERFORM public.create_profile_for_new_user(a, 'probe-old@example.test', 'player');
  PERFORM public.create_profile_for_new_user(b, '', 'coach');
  PERFORM public.create_profile_for_new_user(c, 'probe-third@example.test', 'player');
  PERFORM set_config('request.jwt.claims', '', true);

  UPDATE auth.users SET email = 'probe-new@example.test' WHERE id = a;
  UPDATE auth.users SET email = 'probe-first@example.test' WHERE id = b;
  o := o || format(E'\n%s 1 a changed email reaches the profile', CASE WHEN (SELECT email FROM profiles WHERE id = a) = 'probe-new@example.test' THEN 'PASS' ELSE 'FAIL' END);
  o := o || format(E'\n%s 2 so does the first email of a member who had none', CASE WHEN (SELECT email FROM profiles WHERE id = b) = 'probe-first@example.test' THEN 'PASS' ELSE 'FAIL' END);

  SELECT updated_at INTO v_before FROM profiles WHERE id = a;
  UPDATE auth.users SET last_sign_in_at = now() WHERE id = a;
  o := o || format(E'\n%s 3 signing in does not touch the profile', CASE WHEN (SELECT updated_at FROM profiles WHERE id = a) = v_before THEN 'PASS' ELSE 'FAIL' END);

  -- A stale profile holds the address: the account still changes, the profile stays.
  UPDATE profiles SET email = 'probe-clash@example.test' WHERE id = c;
  UPDATE auth.users SET email = 'probe-clash@example.test' WHERE id = a;
  o := o || format(E'\n%s 4 a clash never blocks the change', CASE WHEN (SELECT email FROM auth.users WHERE id = a) = 'probe-clash@example.test' AND (SELECT email FROM profiles WHERE id = a) = 'probe-new@example.test' THEN 'PASS' ELSE 'FAIL' END);
  o := o || format(E'\n%s 5 members cannot call it', CASE WHEN has_function_privilege('authenticated', 'public.sync_profile_email_from_auth()', 'EXECUTE') OR has_function_privilege('anon', 'public.sync_profile_email_from_auth()', 'EXECUTE') THEN 'FAIL' ELSE 'PASS' END);
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
