-- Who is stopped, and that nobody but the server can ask. Leaves nothing behind.
DO $t$
DECLARE
  o text := '';
  v_profile uuid;
  v_got text[];
  v_want text[] := ARRAY['p-dead@example.test', 'p-gone-after-release@example.test', 'p-left@example.test', 'p-recent@example.test', 'p-retried@example.test', 'p-spam@example.test', 'p-three@example.test'];
  c text;
BEGIN
  SELECT id INTO v_profile FROM profiles LIMIT 1;
  CREATE TEMP TABLE t_in (address text, status text, days int, kind text) ON COMMIT DROP;
  INSERT INTO t_in VALUES
    ('p-fine@example.test', 'delivered', 5, NULL),
    ('p-two@example.test', 'bounced', 5, 'Transient'), ('p-two@example.test', 'bounced', 4, 'Transient'),
    ('P-Three@Example.test', 'bounced', 5, 'Transient'), ('p-three@example.test', 'bounced', 4, 'Transient'), ('p-three@example.test', 'bounced', 3, 'Transient'),
    ('p-reset@example.test', 'bounced', 9, 'Transient'), ('p-reset@example.test', 'bounced', 8, 'Transient'), ('p-reset@example.test', 'bounced', 7, 'Transient'),
    ('p-reset@example.test', 'opened', 6, NULL), ('p-reset@example.test', 'bounced', 5, 'Transient'), ('p-reset@example.test', 'bounced', 4, 'Transient'),
    ('p-dead@example.test', 'bounced', 5, 'Permanent'), ('p-dead@example.test', 'delivered', 1, NULL),
    ('p-spam@example.test', 'complained', 9, NULL), ('p-spam@example.test', 'delivered', 1, NULL),
    ('p-left@example.test', 'unsubscribed', 9, NULL),
    ('p-released@example.test', 'bounced', 9, 'Transient'), ('p-released@example.test', 'bounced', 8, 'Transient'), ('p-released@example.test', 'bounced', 7, 'Permanent'),
    ('p-gone-after-release@example.test', 'bounced', 9, 'Permanent'), ('p-gone-after-release@example.test', 'bounced', 1, 'Permanent'),
    -- 3 in a row pause for 30 days: 10 days ago, still; 31 days ago, free; one more bounce, paused again.
    ('p-recent@example.test', 'bounced', 60, 'Transient'), ('p-recent@example.test', 'bounced', 50, 'Transient'), ('p-recent@example.test', 'bounced', 10, 'Transient'),
    ('p-rested@example.test', 'bounced', 33, 'Transient'), ('p-rested@example.test', 'bounced', 32, 'Transient'), ('p-rested@example.test', 'bounced', 31, 'Transient'),
    ('p-retried@example.test', 'bounced', 33, 'Transient'), ('p-retried@example.test', 'bounced', 32, 'Transient'), ('p-retried@example.test', 'bounced', 31, 'Transient'), ('p-retried@example.test', 'bounced', 0, 'Transient'),
    ('p-waiting@example.test', 'sent', 1, NULL), ('p-waiting@example.test', 'failed', 1, NULL);
  INSERT INTO email_sends (resend_email_id, template_key, recipient_email, subject, status, created_at)
    SELECT 'probe-stop-' || row_number() OVER (), 'probe', address, 'probe', status, now() - make_interval(days => days) FROM t_in;
  INSERT INTO email_events (resend_email_id, event_type, raw_payload, occurred_at)
    SELECT 'probe-stop-' || n, 'bounced', jsonb_build_object('data', jsonb_build_object('bounce', jsonb_build_object('type', kind))), now()
      FROM (SELECT row_number() OVER () n, * FROM t_in) x WHERE kind IS NOT NULL;
  INSERT INTO email_suppression_releases (email, profile_id, released_at, reason) VALUES
    ('p-released@example.test', v_profile, now() - interval '6 days', 'probe'),
    ('p-gone-after-release@example.test', v_profile, now() - interval '6 days', 'probe');

  v_got := public.email_stopped_addresses(ARRAY(SELECT DISTINCT address FROM t_in) || ARRAY[NULL, 'nobody@example.test']);
  o := o || format(E'\n%s 1 exactly the right addresses are stopped: %s', CASE WHEN v_got = v_want THEN 'PASS' ELSE 'FAIL' END, v_got);
  o := o || format(E'\n%s 2 nobody asked, nobody stopped', CASE WHEN public.email_stopped_addresses('{}') = '{}' AND public.email_stopped_addresses(NULL) = '{}' THEN 'PASS' ELSE 'FAIL' END);
  INSERT INTO email_sends (resend_email_id, template_key, recipient_email, subject, status) VALUES ('probe-stop-x', 'probe', 'p-three@example.test', 'probe', 'delivered');
  o := o || format(E'\n%s 3 one that arrives starts the count again', CASE WHEN public.email_stopped_addresses(ARRAY['P-THREE@example.test']) = '{}' THEN 'PASS' ELSE 'FAIL' END);
  FOREACH c IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    o := o || format(E'\n%s 4 %s cannot ask', CASE WHEN has_function_privilege(c, 'public.email_stopped_addresses(text[])', 'EXECUTE') THEN 'FAIL' ELSE 'PASS' END, c);
  END LOOP;
  RAISE EXCEPTION 'PROBE RESULTS: %', o;
END $t$;
ROLLBACK;
