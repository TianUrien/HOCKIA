-- Two members without an email both get a profile; a real address stays unique.
-- Blocking one of them must not ban the other. Leaves nothing behind.
BEGIN;
DO $t$
DECLARE
  o text := '';
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); e uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    SELECT x.id, 'authenticated', 'authenticated', x.email, '{"provider":"apple","providers":["apple"]}', '{}', now(), now()
      FROM (VALUES (a, NULL), (b, NULL), (c, 'probe-one@example.test'), (d, NULL), (e, NULL)) x(id, email);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  PERFORM public.create_profile_for_new_user(a, '', 'player');
  PERFORM public.create_profile_for_new_user(b, '', 'coach');
  o := o || format(E'\n%s 1 two members without an email', CASE WHEN (SELECT count(*) FROM profiles WHERE id IN (a, b) AND email = '') = 2 THEN 'PASS' ELSE 'FAIL' END);
  PERFORM public.create_profile_for_new_user(c, 'probe-one@example.test', 'player');
  BEGIN
    PERFORM public.create_profile_for_new_user(d, 'Probe-One@Example.test', 'player');
    o := o || E'\nFAIL 2 a taken address was accepted';
  EXCEPTION WHEN unique_violation THEN o := o || E'\nPASS 2 a taken address is refused, in any letter case';
  END;
  UPDATE profiles SET is_blocked = true, blocked_at = now() WHERE id = a;
  PERFORM public.create_profile_for_new_user(e, '', 'player');
  o := o || format(E'\n%s 3 blocking one bans nobody else', CASE WHEN EXISTS (SELECT 1 FROM profiles WHERE id = e) AND NOT EXISTS (SELECT 1 FROM banned_emails WHERE source_profile_id = a) THEN 'PASS' ELSE 'FAIL' END);
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
