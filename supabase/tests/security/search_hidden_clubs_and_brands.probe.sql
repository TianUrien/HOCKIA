-- Probe for 20261216090000_search_hides_hidden_clubs_and_brands.sql: a hidden
-- or blocked claimant leaves its club listed without photo, id or claim, and a
-- hidden or blocked brand is not returned.
--
-- Run on STAGING only, AFTER the migration. Nothing is kept: the block ends by
-- raising 'PROBE RESULTS', which rolls back the whole statement.
-- One line per case: PASS <case> → <detail> | FAIL <case> → <detail>.

DO $probe$
DECLARE
  v_viewer uuid; v_club uuid; v_brand_owner uuid; v_brand_name text; v_country int;
  v_state text; v_r jsonb; v_t jsonb; v_w record; v_b int; v_c int; v_ok boolean; v_out text := '';
BEGIN
  SELECT id INTO v_country FROM countries WHERE code = 'DE';
  SELECT id INTO v_viewer FROM profiles WHERE onboarding_completed AND role = 'player' AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at) LIMIT 1;
  SELECT p.id INTO v_club FROM profiles p WHERE p.role = 'club' AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at) LIMIT 1;
  SELECT b.profile_id, b.name INTO v_brand_owner, v_brand_name FROM brands b JOIN profiles p ON p.id = b.profile_id
    WHERE b.deleted_at IS NULL AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at) LIMIT 1;
  IF v_viewer IS NULL OR v_club IS NULL OR v_brand_owner IS NULL THEN
    RAISE EXCEPTION 'PROBE RESULTS: FAIL fixtures missing (viewer %, club %, brand %)', v_viewer IS NOT NULL, v_club IS NOT NULL, v_brand_owner IS NOT NULL;
  END IF;
  DELETE FROM user_blocks WHERE v_viewer IN (blocker_id, blocked_id) AND (v_club IN (blocker_id, blocked_id) OR v_brand_owner IN (blocker_id, blocked_id));
  UPDATE world_clubs SET is_claimed = false, claimed_profile_id = NULL, claimed_at = NULL WHERE claimed_profile_id = v_club;
  UPDATE profiles SET avatar_url = 'https://example.com/probe.png' WHERE id = v_club;
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from, is_claimed, claimed_profile_id, avatar_url)
    VALUES ('probe_hidden_club', 'Zzprobe Hidden HC', 'zzprobe hidden hc', v_country, 'admin', true, v_club, 'https://example.com/probe.png');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated')::text, true);

  FOREACH v_state IN ARRAY ARRAY['visible', 'hidden', 'frozen', 'viewer blocked them', 'they blocked viewer'] LOOP
    UPDATE profiles SET is_blocked = (v_state = 'hidden'), frozen_minor_at = CASE WHEN v_state = 'frozen' THEN now() END WHERE id IN (v_club, v_brand_owner);
    DELETE FROM user_blocks WHERE v_viewer IN (blocker_id, blocked_id) AND (v_club IN (blocker_id, blocked_id) OR v_brand_owner IN (blocker_id, blocked_id));
    IF v_state = 'viewer blocked them' THEN
      INSERT INTO user_blocks (blocker_id, blocked_id) VALUES (v_viewer, v_club), (v_viewer, v_brand_owner);
    ELSIF v_state = 'they blocked viewer' THEN
      INSERT INTO user_blocks (blocker_id, blocked_id) VALUES (v_club, v_viewer), (v_brand_owner, v_viewer);
    END IF;

    SET LOCAL ROLE authenticated;
    v_r := public.search_content('Zzprobe Hidden', 'clubs') -> 'results' -> 0;
    v_t := public.search_clubs_for_transfer('Zzprobe Hidden') -> 0;
    SELECT * INTO v_w FROM public.search_world_clubs('Zzprobe Hidden');
    SELECT count(*) INTO v_b FROM jsonb_array_elements(public.search_content(v_brand_name, 'brands', 100) -> 'results') e WHERE e ->> 'brand_name' = v_brand_name;
    v_c := (public.search_content(v_brand_name, 'brands', 100) #>> '{type_counts,brands}')::int;
    RESET ROLE;

    v_ok := v_r ->> 'club_name' = 'Zzprobe Hidden HC' AND CASE WHEN v_state = 'visible'
      THEN v_r ->> 'claimed_profile_id' = v_club::text AND v_r ->> 'avatar_url' IS NOT NULL AND (v_r ->> 'is_claimed')::boolean
      ELSE v_r ->> 'claimed_profile_id' IS NULL AND v_r ->> 'avatar_url' IS NULL AND NOT (v_r ->> 'is_claimed')::boolean END;
    v_out := v_out || CASE WHEN v_ok THEN 'PASS ' ELSE 'FAIL ' END || v_state || ': club in search_content' || E'\n';
    v_ok := v_t ->> 'name' = 'Zzprobe Hidden HC' AND CASE WHEN v_state = 'visible'
      THEN v_t ->> 'claimed_profile_id' = v_club::text AND v_t ->> 'avatar_url' IS NOT NULL AND (v_t ->> 'is_claimed')::boolean
      ELSE v_t ->> 'claimed_profile_id' IS NULL AND v_t ->> 'avatar_url' IS NULL AND NOT (v_t ->> 'is_claimed')::boolean END;
    v_out := v_out || CASE WHEN v_ok THEN 'PASS ' ELSE 'FAIL ' END || v_state || ': club in search_clubs_for_transfer' || E'\n';
    v_ok := v_w.club_name = 'Zzprobe Hidden HC' AND v_w.is_claimed AND (v_w.avatar_url IS NOT NULL) = (v_state = 'visible');
    v_out := v_out || CASE WHEN v_ok THEN 'PASS ' ELSE 'FAIL ' END || v_state || ': club in search_world_clubs' || E'\n';
    v_ok := CASE WHEN v_state = 'visible' THEN v_b >= 1 ELSE v_b = 0 END;
    v_out := v_out || CASE WHEN v_ok THEN 'PASS ' ELSE 'FAIL ' END || v_state || ': brand → ' || v_b || ' returned, count ' || v_c || E'\n';
  END LOOP;
  RAISE EXCEPTION E'PROBE RESULTS\n%', v_out;
END;
$probe$;
