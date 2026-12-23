-- Probe for 20261215210000_club_search_spelling.sql: the spelling cases, that
-- nothing found by the old literal search is lost, that members reach the new
-- matching through the three RPCs, and that the helpers are not callable.
--
-- Run on STAGING only, AFTER the migration. Nothing is kept: the block ends by
-- raising 'PROBE RESULTS', which rolls back the whole statement.
-- One line per case: PASS <case> → <detail> | FAIL <case> → <detail>.

DO $probe$
DECLARE
  -- stored name, query, expected rank ('' = no match)
  v_cases text[][] := ARRAY[
    ['rw köln', 'Rot-Weiss Köln', '0'],
    ['rw köln', 'rot weiß koeln', '0'],
    ['rw köln', 'RW Koln', '0'],
    ['rw köln', 'Koln', '1'],
    ['rot weiß köln', 'Rot-Weiss Köln', '0'],
    ['rot weiß köln', 'Rot-Wei', '0'],
    ['rot weiß köln', 'RW Köln', '0'],
    ['schwarz-weiß köln', 'SW Köln', '0'],
    ['schwarz-weiß köln', 'Rot-Weiss Köln', ''],
    ['htc schwarz-weiß neuss', 'Schwarz Weiss Neuss', '1'],
    ['blau weiss köln', 'bw koeln', '0'],
    ['norwich city hc', 'Rot-Weiss', ''],
    ['düsseldorfer hc', 'Duesseldorf', '0'],
    ['club atlético san vicente', 'atletico san', '1'],
    ['old brendan''s club', 'Brendans', '1'],
    ['s.i.t.a.s', 'sitas', '0'],
    ['buenos aires cricket', 'enos', '1'],
    ['großlottbeker thgc', 'Grosslottbek', '0'],
    ['rw köln', '--', '']
  ];
  v_i int; v_got int; v_n int; v_m int; v_user uuid; v_country int; v_json jsonb; v_t timestamptz; v_ms numeric;
  v_out text := '';
BEGIN
  FOR v_i IN 1 .. array_length(v_cases, 1) LOOP
    v_got := public._club_search_rank(v_cases[v_i][1], lower(v_cases[v_i][2]), public._club_search_fold(v_cases[v_i][2]),
                                      public._club_search_short(public._club_search_fold(v_cases[v_i][2])));
    v_out := v_out || CASE WHEN COALESCE(v_got::text, '') = v_cases[v_i][3] THEN 'PASS ' ELSE 'FAIL ' END
      || v_cases[v_i][2] || ' in ' || v_cases[v_i][1] || ' → ' || COALESCE(v_got::text, 'none') || E'\n';
  END LOOP;

  -- Decomposed accents (o + U+0308, what a Mac can paste).
  v_out := v_out || CASE WHEN public._club_search_fold(U&'Ko\0308ln') = 'koln' THEN 'PASS' ELSE 'FAIL' END || ' decomposed accent' || E'\n';

  -- Nothing lost: for pieces of every real name, each literal match still matches.
  SELECT count(*), count(*) FILTER (WHERE public._club_search_rank(wc.club_name_normalized, q.piece, public._club_search_fold(q.piece), public._club_search_short(public._club_search_fold(q.piece))) IS NULL)
    INTO v_n, v_m
    FROM (SELECT DISTINCT substr(club_name_normalized, s, l) AS piece
            FROM world_clubs, (VALUES (1, 2), (1, 5), (3, 4), (5, 6), (1, 60)) AS x(s, l)
           WHERE char_length(substr(club_name_normalized, s, l)) >= 2) q
    JOIN world_clubs wc ON wc.club_name_normalized LIKE '%' || q.piece || '%';
  v_out := v_out || CASE WHEN v_n > 0 AND v_m = 0 THEN 'PASS' ELSE 'FAIL' END || ' literal matches kept → ' || v_n || ' checked, ' || v_m || ' lost' || E'\n';

  -- Through the RPCs, as a member.
  SELECT id INTO v_country FROM countries WHERE code = 'DE';
  INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, created_from)
    VALUES ('probe_rw_teststadt', 'RW Probestädt', 'rw probestädt', v_country, 'admin');
  SELECT id INTO v_user FROM profiles WHERE onboarding_completed AND role = 'player' LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_n FROM public.search_world_clubs('Rot-Weiss Probestaedt', 8, v_country);
  v_out := v_out || CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END || ' search_world_clubs → ' || v_n || E'\n';
  SELECT jsonb_array_length(public.search_clubs_for_transfer('Rot-Weiss Probestadt')) INTO v_n;
  v_out := v_out || CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END || ' search_clubs_for_transfer → ' || v_n || E'\n';
  v_json := public.search_content('Rot-Weiss Probestädt');
  v_out := v_out || CASE WHEN (v_json #>> '{type_counts,clubs}') = '1' AND v_json @> '{"results":[{"result_type":"club","club_name":"RW Probestädt"}]}' THEN 'PASS' ELSE 'FAIL' END || ' search_content → ' || (v_json -> 'type_counts')::text || E'\n';
  BEGIN
    PERFORM public._club_search_fold('x');
    v_out := v_out || 'FAIL helper callable by members' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || 'PASS helper not callable by members' || E'\n';
  END;
  v_t := clock_timestamp();
  FOR v_i IN 1 .. 20 LOOP PERFORM count(*) FROM public.search_world_clubs('hockey club zz'); END LOOP;
  v_ms := extract(epoch FROM clock_timestamp() - v_t) * 1000 / 20;
  RESET ROLE;
  SELECT count(*) INTO v_n FROM world_clubs;
  v_out := v_out || 'INFO search_world_clubs, no match: ' || round(v_ms, 1) || ' ms over ' || v_n || ' clubs' || E'\n';
  RAISE EXCEPTION E'PROBE RESULTS\n%', v_out;
END;
$probe$;
