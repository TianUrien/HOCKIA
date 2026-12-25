-- Probe for 20261224190000: spam samples cleared at 90 days.
-- Run on STAGING only via execute_sql, as one statement batch. One
-- transaction, rolled back by the final RAISE.
--
-- Expected:
--   cleared=1
--   old sample gone, its row and counts kept (people=5)
--   88-day sample kept        daily_limit row untouched
--   second run cleared=0
--   member refused            signed-out cannot execute
--   cron job scheduled=1

BEGIN;
DO $probe$
DECLARE
  u constant uuid := '75dc2d0d-47de-4070-85d7-a269e96aaade';  -- staging: Signup Player
  r text := ''; n int; t text; p int;
BEGIN
  DELETE FROM public.spam_signals WHERE user_id = u;
  INSERT INTO public.spam_signals (user_id, kind, signal_key, people_count, identical_count, sample_text, first_seen_at, last_seen_at) VALUES
    (u, 'repeated_first_message', 'probe-old',  5, 5, 'old sample',  now() - interval '89 days' - interval '1 hour', now() - interval '1 day'),
    (u, 'repeated_first_message', 'probe-new',  4, 4, 'new sample',  now() - interval '88 days', now()),
    (u, 'daily_limit',            '2026-09-01', 9, NULL, NULL,       now() - interval '120 days', now() - interval '120 days');

  -- As cron runs it: no claims.
  PERFORM set_config('request.jwt.claims', '', true);
  n := public.clear_expired_spam_samples();
  r := r || format('cleared=%s | ', n);

  SELECT sample_text, people_count INTO t, p FROM public.spam_signals WHERE user_id = u AND signal_key = 'probe-old';
  r := r || format('old sample %s, row kept people=%s | ', CASE WHEN t IS NULL THEN 'gone' ELSE 'STILL THERE' END, p);
  SELECT sample_text INTO t FROM public.spam_signals WHERE user_id = u AND signal_key = 'probe-new';
  r := r || format('88-day sample %s | ', CASE WHEN t = 'new sample' THEN 'kept' ELSE 'LOST' END);
  SELECT count(*) INTO n FROM public.spam_signals WHERE user_id = u AND kind = 'daily_limit' AND people_count = 9;
  r := r || format('daily_limit rows=%s | ', n);

  n := public.clear_expired_spam_samples();
  r := r || format('second run cleared=%s | ', n);

  -- A signed-in member who is not an admin.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.clear_expired_spam_samples();
    r := r || 'member RAN IT | ';
  EXCEPTION WHEN others THEN
    r := r || format('member refused (%s) | ', SQLERRM);
  END;
  RESET ROLE;

  r := r || format('signed-out can execute=%s | ', has_function_privilege('anon', 'public.clear_expired_spam_samples()', 'EXECUTE'));
  SELECT count(*) INTO n FROM cron.job WHERE jobname = 'clear_expired_spam_samples_daily';
  r := r || format('cron job scheduled=%s', n);

  RAISE EXCEPTION 'PROBE (rolled back): %', r;
END
$probe$;
