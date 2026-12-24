-- Probe: the stored text of Hockia AI questions is cleared, rows and counts stay.
-- Run against staging after 20261224210000. Everything is rolled back.
--
-- Uses two existing staging test members (U deletes, V is the control).
-- Expected in the final message:
--   old row cleared right=(t)        category unchanged
--   three recent rows still hold text=3      second daily questions=0
--   old search text cleared, row kept=1  88-day search text kept=1
--   member refused daily
--   chat row text left=0  fresh kept=1  other member kept=1
--   feedback of deleted chat cleared=true  other feedback kept=true
--   after account delete: fresh text left=0, row kept with no member,
--   search text left=0, search row kept=1, other member kept=1
BEGIN;
DO $t$
DECLARE
  u constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade';
  v constant uuid := '48111dbd-cce7-4ed3-991d-9d46d2959a48';
  r text := ''; j jsonb; ok boolean; n int; cat_before text; cat_after text; chat uuid; rt text;
  pf constant jsonb := '{"roles":["player"],"text_query":"left words","summary":"model summary","_meta":{"kind":"search","signals":["word"],"router_signals":["w2"],"applied_role_summary":"x","handler":"h"}}';
BEGIN
  INSERT INTO discovery_events (user_id, role, query_text, intent, parsed_filters, result_count, error_message, created_at) VALUES
    (u, 'player', 'probe old',   'search', pf, 0, NULL,   now() - interval '89 days' - interval '1 hour'),
    (u, 'player', 'probe fresh', 'search', pf, 0, 'boom', now() - interval '1 hour'),
    (u, 'player', 'probe chat',  'search', pf, 2, NULL,   now() - interval '3 days'),
    (v, 'player', 'probe other', 'search', pf, 1, NULL,   now() - interval '3 days');
  SELECT public.discovery_zero_result_category(intent, parsed_filters, error_message) INTO cat_before
    FROM discovery_events WHERE query_text = 'probe old';
  INSERT INTO hockia_ai_chats (user_id, kind, title, messages, created_at, updated_at) VALUES
    (u, 'search', 't', '[{"id":"probe-m1","role":"assistant"},{"id":"probe-u1","role":"user"}]',
     now() - interval '3 days' - interval '1 minute', now() - interval '3 days' + interval '2 minutes')
    RETURNING id INTO chat;
  INSERT INTO hockia_ai_feedback (user_id, message_id, rating, question, answer, comment) VALUES
    (u, 'probe-m1', 'down', 'q', 'a', 'c'), (u, 'probe-m2', 'down', 'q2', 'a2', 'c2');
  INSERT INTO events (event_name, user_id, properties, created_at) VALUES
    ('search', v, '{"search_term":"old typed","result_count":7}', now() - interval '89 days' - interval '1 hour'),
    ('search', v, '{"search_term":"new typed","result_count":8}', now() - interval '88 days');
  INSERT INTO events (event_name, user_id, properties) VALUES
    ('search', u, '{"search_term":"typed","result_count":3}'),
    ('search_result_click', u, '{"query":"typed","position":1}');

  PERFORM set_config('request.jwt.claims', '', true);
  j := public.clear_expired_ai_question_text();
  r := r || 'daily=' || j::text || ' | ';
  SELECT query_text = '' AND text_cleared_at IS NOT NULL AND parsed_filters->>'text_query' = '(cleared)'
         AND NOT parsed_filters ? 'summary' AND NOT (parsed_filters->'_meta') ? 'signals'
         AND NOT (parsed_filters->'_meta') ? 'router_signals' AND NOT (parsed_filters->'_meta') ? 'applied_role_summary'
         AND parsed_filters->'_meta'->>'kind' = 'search' AND parsed_filters->'roles' = '["player"]'
    INTO ok FROM discovery_events
   WHERE user_id = u AND created_at < now() - interval '80 days' AND result_count = 0
   ORDER BY created_at DESC LIMIT 1;
  r := r || format('old row cleared right=(%s) | ', CASE WHEN ok THEN 't' ELSE 'f' END);
  SELECT public.discovery_zero_result_category(intent, parsed_filters, error_message) INTO cat_after
    FROM discovery_events WHERE user_id = u AND created_at < now() - interval '80 days' ORDER BY created_at DESC LIMIT 1;
  r := r || format('category %s -> %s | ', cat_before, cat_after);
  SELECT count(*) INTO n FROM discovery_events WHERE query_text IN ('probe fresh','probe chat','probe other');
  r := r || 'three recent rows still hold text=' || n || ' | ';
  SELECT count(*) INTO n FROM events WHERE user_id = v AND event_name = 'search' AND properties->>'result_count' = '7' AND NOT properties ? 'search_term';
  r := r || 'old search text cleared, row kept=' || n;
  SELECT count(*) INTO n FROM events WHERE user_id = v AND event_name = 'search' AND properties->>'search_term' = 'new typed';
  r := r || ' 88-day search text kept=' || n || ' | ';
  j := public.clear_expired_ai_question_text();
  r := r || 'second daily questions=' || (j->>'questions') || ' | ';

  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.clear_expired_ai_question_text();
    r := r || 'member RAN daily | ';
  EXCEPTION WHEN others THEN r := r || 'member refused daily | ';
  END;
  DELETE FROM hockia_ai_chats WHERE id = chat;
  RESET ROLE;
  SELECT count(*) INTO n FROM discovery_events WHERE query_text = 'probe chat';  r := r || 'chat row text left=' || n;
  SELECT count(*) INTO n FROM discovery_events WHERE query_text = 'probe fresh'; r := r || ' fresh kept=' || n;
  SELECT count(*) INTO n FROM discovery_events WHERE query_text = 'probe other'; r := r || ' other member kept=' || n || ' | ';
  SELECT (question IS NULL AND answer IS NULL AND comment IS NULL AND rating IS NOT NULL)::text INTO rt
    FROM hockia_ai_feedback WHERE user_id = u AND message_id = 'probe-m1';
  r := r || 'feedback of deleted chat cleared=' || rt;
  SELECT (question = 'q2' AND comment = 'c2')::text INTO rt FROM hockia_ai_feedback WHERE user_id = u AND message_id = 'probe-m2';
  r := r || ' other feedback kept=' || rt || ' | ';

  DELETE FROM profiles WHERE id = u;
  SELECT count(*) INTO n FROM discovery_events WHERE query_text = 'probe fresh';
  r := r || 'after account delete: fresh text left=' || n;
  SELECT count(*) INTO n FROM discovery_events
   WHERE error_message = '(cleared)' AND user_id IS NULL AND text_cleared_at IS NOT NULL AND created_at > now() - interval '2 hours';
  r := r || ' fresh row kept, no member, error marked=' || n;
  SELECT count(*) INTO n FROM events
   WHERE created_at > now() - interval '1 minute' AND event_name IN ('search','search_result_click')
     AND user_id IS NULL AND (properties ? 'search_term' OR properties ? 'query');
  r := r || ' search text left=' || n;
  SELECT count(*) INTO n FROM events
   WHERE created_at > now() - interval '1 minute' AND event_name = 'search' AND user_id IS NULL AND properties->>'result_count' = '3';
  r := r || ' search row kept=' || n;
  SELECT count(*) INTO n FROM discovery_events WHERE query_text = 'probe other';
  r := r || ' other member kept=' || n;
  RAISE EXCEPTION 'PROBE (rolled back): %', r;
END
$t$;
ROLLBACK;
