-- Email quota guard.
--
-- Every Hockia email leaves through one sending account with a monthly
-- allowance, and that includes the sign-in, confirmation and password emails
-- sent by the sign-in service. If bulk email used the whole allowance, a member
-- asking for a password link would get nothing and be locked out.
--
-- This adds:
--   1. email_quota_status(): how much of the current cycle is used.
--   2. check_email_quota_alert(): hourly; tells the founder once per cycle at
--      the warning level and once at the hold level.
-- The senders (functions' _shared/email-quota.ts) read (1) and, at the hold
-- level, drop bulk email (openings, digests, reminders, campaigns) so that
-- sign-in, message and application emails keep their room. Dropped email is
-- not queued: nobody gets a pile of old openings when the cycle resets.
--
-- What is counted: our own sends (email_sends, not failed) plus the emails the
-- sign-in service sent, which we only see as provider events with no send of
-- ours. The cycle follows the plan's reset moment, not the calendar month.
--
-- Settings (app_settings, all optional; change without a deploy):
--   email_quota_monthly_limit   default 50000
--   email_quota_cycle_anchor    default 2026-12-16T15:21:49Z (any past reset)
--   email_quota_warn_pct        default 80
--   email_quota_hold_pct        default 95
SET search_path = public;

CREATE OR REPLACE FUNCTION public.email_quota_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c_limit  constant integer := 50000;
  c_anchor constant timestamptz := '2026-12-16T15:21:49Z';
  c_warn   constant numeric := 80;
  c_hold   constant numeric := 95;
  v_limit  integer := c_limit;
  v_anchor timestamptz := c_anchor;
  v_warn   numeric := c_warn;
  v_hold   numeric := c_hold;
  v_now    timestamptz := now();
  v_months integer;
  v_start  timestamptz;
  v_end    timestamptz;
  v_ours   integer;
  v_signin integer;
  v_used   integer;
  v_pct    numeric;
BEGIN
  -- A setting that cannot be read as a number or a date falls back to its
  -- default: a typo must not turn the guard off or hold everything.
  BEGIN
    SELECT nullif(btrim(value), '')::integer INTO v_limit FROM app_settings WHERE key = 'email_quota_monthly_limit';
  EXCEPTION WHEN others THEN v_limit := NULL; END;
  IF v_limit IS NULL OR v_limit <= 0 THEN v_limit := c_limit; END IF;

  BEGIN
    SELECT nullif(btrim(value), '')::timestamptz INTO v_anchor FROM app_settings WHERE key = 'email_quota_cycle_anchor';
  EXCEPTION WHEN others THEN v_anchor := NULL; END;
  IF v_anchor IS NULL OR v_anchor > v_now THEN v_anchor := c_anchor; END IF;

  BEGIN
    SELECT nullif(btrim(value), '')::numeric INTO v_warn FROM app_settings WHERE key = 'email_quota_warn_pct';
  EXCEPTION WHEN others THEN v_warn := NULL; END;
  IF v_warn IS NULL OR v_warn <= 0 OR v_warn > 100 THEN v_warn := c_warn; END IF;

  BEGIN
    SELECT nullif(btrim(value), '')::numeric INTO v_hold FROM app_settings WHERE key = 'email_quota_hold_pct';
  EXCEPTION WHEN others THEN v_hold := NULL; END;
  IF v_hold IS NULL OR v_hold <= 0 OR v_hold > 100 THEN v_hold := c_hold; END IF;
  IF v_hold < v_warn THEN v_hold := v_warn; END IF;

  -- The cycle that contains now: the anchor moved forward by whole months.
  v_months := (extract(year from age(v_now, v_anchor)) * 12 + extract(month from age(v_now, v_anchor)))::integer;
  v_start := v_anchor + make_interval(months => v_months);
  IF v_start > v_now THEN
    v_months := v_months - 1;
    v_start := v_anchor + make_interval(months => v_months);
  END IF;
  v_end := v_anchor + make_interval(months => v_months + 1);

  SELECT count(*) INTO v_ours
    FROM email_sends
   WHERE created_at >= v_start AND status <> 'failed';

  SELECT count(DISTINCT resend_email_id) INTO v_signin
    FROM email_events
   WHERE send_id IS NULL AND created_at >= v_start AND resend_email_id IS NOT NULL;

  v_used := v_ours + v_signin;
  v_pct := round(v_used * 100.0 / v_limit, 1);

  RETURN jsonb_build_object(
    'limit', v_limit,
    'used', v_used,
    'our_sends', v_ours,
    'sign_in_emails', v_signin,
    'pct', v_pct,
    'warn_pct', v_warn,
    'hold_pct', v_hold,
    'cycle_start', v_start,
    'cycle_end', v_end,
    'state', CASE WHEN v_pct >= v_hold THEN 'hold' WHEN v_pct >= v_warn THEN 'warn' ELSE 'ok' END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.email_quota_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_quota_status() TO service_role;

COMMENT ON FUNCTION public.email_quota_status() IS
  'Share of the sending account''s monthly allowance used in the current cycle (our sends plus sign-in emails). state: ok, warn or hold. Read by the email senders and by check_email_quota_alert().';


-- One alert per level per cycle. The stamp in app_settings is the lock.
CREATE OR REPLACE FUNCTION public.check_email_quota_alert()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status    jsonb := public.email_quota_status();
  v_state     text := v_status->>'state';
  v_cycle     text := v_status->>'cycle_start';
  v_stamp     text;
  v_done_warn boolean;
  v_done_hold boolean;
  v_level     text;
  v_recipient text;
  v_queued    boolean := false;
BEGIN
  -- Cron (claims-less) or an admin may run it; nothing else.
  IF NOT (
    public.is_platform_admin()
    OR COALESCE(current_setting('request.jwt.claims', true), '') = ''
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  IF v_state = 'ok' THEN
    RETURN v_status || jsonb_build_object('alert', 'none', 'queued', false);
  END IF;

  SELECT value INTO v_stamp FROM app_settings WHERE key = 'email_quota_alerted';
  v_done_warn := v_stamp IN (v_cycle || '|warn', v_cycle || '|hold');
  v_done_hold := v_stamp = v_cycle || '|hold';

  IF v_state = 'hold' AND NOT COALESCE(v_done_hold, false) THEN
    v_level := 'hold';
  ELSIF v_state = 'warn' AND NOT COALESCE(v_done_warn, false) THEN
    v_level := 'warn';
  ELSE
    RETURN v_status || jsonb_build_object('alert', 'already_sent', 'queued', false);
  END IF;

  INSERT INTO app_settings (key, value) VALUES ('email_quota_alerted', v_cycle || '|' || v_level)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

  SELECT value INTO v_recipient FROM app_settings WHERE key = 'admin_digest_email';
  IF v_recipient IS NOT NULL AND v_recipient <> '' THEN
    INSERT INTO admin_digest_queue (recipient, payload)
    VALUES (v_recipient, v_status || jsonb_build_object('kind', 'email_quota_alert', 'level', v_level));
    v_queued := true;
  END IF;

  RETURN v_status || jsonb_build_object('alert', v_level, 'queued', v_queued);
END;
$$;

REVOKE ALL ON FUNCTION public.check_email_quota_alert() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_email_quota_alert() TO authenticated, service_role;


-- The weekly market digest skips itself when the queue got a row in the last
-- 5 days. Alerts share the queue and must not count towards that, or a quota
-- alert would silence the digest. Restated from 20261003140000 with the one
-- condition widened.
CREATE OR REPLACE FUNCTION public.enqueue_admin_market_digest()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_recipient text;
BEGIN
  -- Cron (claims-less) or an admin may enqueue; nothing else.
  IF NOT (
    public.is_platform_admin()
    OR COALESCE(current_setting('request.jwt.claims', true), '') = ''
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  -- Cooldown guard (cron-jitter class: cooldown must be < cadence — 5 days
  -- for a weekly job, so a retried/rescheduled run cannot double-send but a
  -- normal next week always passes). AI spend alerts share the queue but
  -- are not digests: they never count towards the cooldown.
  IF EXISTS (
    SELECT 1 FROM admin_digest_queue
    WHERE created_at > timezone('utc', now()) - interval '5 days'
      AND COALESCE(payload->>'kind', '') NOT IN ('ai_spend_alert', 'email_quota_alert')
  ) THEN
    RAISE NOTICE 'admin market digest: skipped (sent within cooldown)';
    RETURN;
  END IF;

  SELECT value INTO v_recipient FROM app_settings WHERE key = 'admin_digest_email';
  IF v_recipient IS NULL OR v_recipient = '' THEN
    RAISE NOTICE 'admin market digest: no recipient configured';
    RETURN;
  END IF;

  INSERT INTO admin_digest_queue (recipient, payload)
  VALUES (v_recipient, public.admin_market_intelligence_impl(90));
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_admin_market_digest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_admin_market_digest() TO authenticated, service_role;


-- Hourly, at minute 12 (clear of the other jobs on the hour and at :05/:07).
DO $$
BEGIN
  PERFORM cron.unschedule('email_quota_alert_hourly');
EXCEPTION
  WHEN undefined_function THEN NULL;
  WHEN insufficient_privilege THEN RAISE NOTICE 'Insufficient privilege to unschedule; continuing';
  WHEN others THEN RAISE NOTICE 'No prior email_quota_alert_hourly schedule found';
END $$;
DO $$
BEGIN
  PERFORM cron.schedule('email_quota_alert_hourly', '12 * * * *',
    $cron$SELECT public.check_email_quota_alert();$cron$);
EXCEPTION
  WHEN undefined_function THEN RAISE NOTICE 'pg_cron not available; email_quota_alert_hourly not scheduled';
END $$;


-- Self-check: the status is readable and consistent.
DO $check$
DECLARE s jsonb := public.email_quota_status();
BEGIN
  IF (s->>'cycle_start')::timestamptz > now() OR (s->>'cycle_end')::timestamptz <= now() THEN
    RAISE EXCEPTION 'email_quota_status: now is outside the cycle it returned: %', s;
  END IF;
  IF (s->>'used')::integer <> (s->>'our_sends')::integer + (s->>'sign_in_emails')::integer THEN
    RAISE EXCEPTION 'email_quota_status: parts do not add up: %', s;
  END IF;
  IF s->>'state' NOT IN ('ok', 'warn', 'hold') THEN
    RAISE EXCEPTION 'email_quota_status: unknown state: %', s;
  END IF;
END
$check$;
