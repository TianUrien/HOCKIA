-- Probe for 20261130120000: an admin block bans the member in Supabase Auth and
-- ends their sessions; unblock lifts the ban unless the age gate holds it.
-- Run on STAGING only (fixture ids are the E2E accounts there) via execute_sql.
-- Identities are switched with request.jwt.claims (is_platform_admin reads them).
-- Everything happens in one transaction that the final RAISE rolls back.

DO $probe$
DECLARE
  c_admin  constant uuid := '38965930-2a53-47bf-85af-a0e9852c257b';  -- E2E club, given admin claims below
  c_player constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';  -- E2E player (the member blocked)
  v_n int; v_ban timestamptz; v_out text := '';
  admin_claims text := json_build_object('sub', c_admin, 'role', 'authenticated', 'app_metadata', json_build_object('is_admin', true))::text;
BEGIN
  -- fixture: one open session for the member
  INSERT INTO auth.sessions (id, user_id, created_at, updated_at) VALUES (gen_random_uuid(), c_player, now(), now());

  -- A1 a non-admin cannot block
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c_player, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.admin_block_user(c_admin, 'probe');
    v_out := v_out || E'\nFAIL A1 non-admin blocked someone';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s A1 non-admin refused → %s', CASE WHEN sqlerrm LIKE '%Unauthorized%' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 50));
  END;

  -- A2 an admin cannot block their own account
  PERFORM set_config('request.jwt.claims', admin_claims, true);
  BEGIN
    PERFORM public.admin_block_user(c_admin, 'probe');
    v_out := v_out || E'\nFAIL A2 admin blocked themself';
  EXCEPTION WHEN OTHERS THEN
    v_out := v_out || E'\n' || format('%s A2 self-block refused → %s', CASE WHEN sqlerrm LIKE '%own account%' THEN 'PASS' ELSE 'FAIL' END, left(sqlerrm, 50));
  END;

  -- B1 block: banned, sessions gone, profile hidden
  PERFORM public.admin_block_user(c_player, 'probe');
  SELECT banned_until INTO v_ban FROM auth.users WHERE id = c_player;
  SELECT count(*) INTO v_n FROM auth.sessions WHERE user_id = c_player;
  v_out := v_out || E'\n' || format('%s B1 block bans the member → %s', CASE WHEN v_ban > now() + interval '50 years' THEN 'PASS' ELSE 'FAIL' END, v_ban);
  v_out := v_out || E'\n' || format('%s B2 block ends every session → %s left', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);
  SELECT count(*) INTO v_n FROM profiles WHERE id = c_player AND is_blocked;
  v_out := v_out || E'\n' || format('%s B3 profile marked blocked', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END);

  -- C1 unblock lifts the ban
  PERFORM public.admin_unblock_user(c_player);
  SELECT banned_until INTO v_ban FROM auth.users WHERE id = c_player;
  v_out := v_out || E'\n' || format('%s C1 unblock lifts the ban → %s', CASE WHEN v_ban IS NULL THEN 'PASS' ELSE 'FAIL' END, coalesce(v_ban::text, 'null'));

  -- C2 unblock keeps the age-gate ban of a frozen under-18 account
  PERFORM public.admin_block_user(c_player, 'probe');
  UPDATE profiles SET frozen_minor_at = now() WHERE id = c_player;
  PERFORM public.admin_unblock_user(c_player);
  SELECT banned_until INTO v_ban FROM auth.users WHERE id = c_player;
  v_out := v_out || E'\n' || format('%s C2 frozen minor stays banned after unblock', CASE WHEN v_ban > now() THEN 'PASS' ELSE 'FAIL' END);

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE EXCEPTION 'PROBE RESULTS:%', v_out;
END
$probe$;
