-- =========================================================================
-- Opportunity freshness: "Is this one still open?"
-- =========================================================================
-- Founder rulings of 11 Dec 2026 (Opportunities redesign, slice 2):
--   * The publisher is asked "Is this one still open?" when the start date
--     has passed, or 60 days after posting. No answer in 7 days closes the
--     opportunity. A reminder goes out on day 6.
--   * After "Still open", the publisher is asked again 60 days later.
--   * One question at a time per publisher, oldest opportunity first.
--   * In-app notification and push only. No email (club email volume rule).
--
-- What ships here (all additive; no existing function, policy or trigger is
-- redefined, so clients already in the field are not affected):
--   1. profile_notification_kind + 'opportunity_still_open_prompt',
--      'opportunity_still_open_last_call', 'opportunity_closed_unconfirmed'.
--      Not used by any statement in this file (a new enum value cannot be
--      used in the transaction that adds it); only inside function bodies.
--   2. application_response_settings.freshness_enabled (default false):
--      the job returns early while it is off. Deploy-dark.
--   3. opportunities.still_open_confirmed_at: when the publisher last said
--      it is still open (or reopened it). Public like the rest of the row:
--      the detail page shows "Confirmed open by the club N days ago".
--   4. opportunity_freshness_prompts: the pending question, one row per
--      opportunity. RLS: the publisher reads their own rows; every write
--      goes through the functions below.
--   5. opportunities_mark_reopened(): BEFORE UPDATE trigger; a closed
--      opportunity that is opened again counts as confirmed that moment, so
--      the 60 days start again instead of asking the next morning.
--   6. confirm_opportunity_still_open(uuid): the publisher's "Still open".
--   7. run_opportunity_freshness(): the daily job (service role only):
--      tidy, close after 7 days, remind on day 6, ask.
--      pg_cron 'opportunity_freshness_daily' at 07:45 UTC, after the
--      deadline sweep (close_expired_opportunities, 07:30 UTC).
--
-- Fences: a publisher who is hidden (blocked or frozen minor) is never
-- asked or notified; their overdue question still closes the opportunity.
-- Test accounts are asked on staging only (house pattern).
--
-- Rollback: supabase/rollbacks/20261211100000_opportunity_freshness.down.sql
-- Probe:    supabase/tests/security/opportunity_freshness.probe.sql (staging, rolled back)
-- =========================================================================


-- ═══ 1 · Notification kinds ═══

ALTER TYPE public.profile_notification_kind ADD VALUE IF NOT EXISTS 'opportunity_still_open_prompt';
ALTER TYPE public.profile_notification_kind ADD VALUE IF NOT EXISTS 'opportunity_still_open_last_call';
ALTER TYPE public.profile_notification_kind ADD VALUE IF NOT EXISTS 'opportunity_closed_unconfirmed';


-- ═══ 2 · Switch (deploy-dark) ═══

ALTER TABLE public.application_response_settings
  ADD COLUMN IF NOT EXISTS freshness_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.application_response_settings.freshness_enabled IS
  'Master switch for run_opportunity_freshness (still-open question, day-6 reminder, close after 7 days). Off = the job does nothing.';


-- ═══ 3 · Confirmed timestamp ═══

ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS still_open_confirmed_at timestamptz;

COMMENT ON COLUMN public.opportunities.still_open_confirmed_at IS
  'When the publisher last confirmed the opportunity is still open (answered the question, or reopened it). NULL = never asked or never answered.';


-- ═══ 4 · Pending questions ═══

CREATE TABLE IF NOT EXISTS public.opportunity_freshness_prompts (
  opportunity_id uuid PRIMARY KEY REFERENCES public.opportunities(id) ON DELETE CASCADE,
  publisher_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason         text NOT NULL CHECK (reason IN ('start_date', 'age')),
  asked_at       timestamptz NOT NULL DEFAULT timezone('utc', now()),
  reminded_at    timestamptz
);

CREATE INDEX IF NOT EXISTS opportunity_freshness_prompts_publisher_idx
  ON public.opportunity_freshness_prompts (publisher_id, asked_at);

COMMENT ON TABLE public.opportunity_freshness_prompts IS
  'The pending "Is this one still open?" question, one row per opportunity. Written only by run_opportunity_freshness and confirm_opportunity_still_open; the publisher reads their own rows.';

ALTER TABLE public.opportunity_freshness_prompts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.opportunity_freshness_prompts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.opportunity_freshness_prompts TO authenticated;
GRANT ALL ON TABLE public.opportunity_freshness_prompts TO service_role;

DROP POLICY IF EXISTS opportunity_freshness_prompts_publisher_read ON public.opportunity_freshness_prompts;
CREATE POLICY opportunity_freshness_prompts_publisher_read
  ON public.opportunity_freshness_prompts
  FOR SELECT TO authenticated
  USING (publisher_id = (SELECT auth.uid()));


-- ═══ 5 · A reopen counts as confirmed ═══

CREATE OR REPLACE FUNCTION public.opportunities_mark_reopened()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'open' AND OLD.status = 'closed' THEN
    NEW.still_open_confirmed_at := timezone('utc', now());
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.opportunities_mark_reopened() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS opportunities_mark_reopened ON public.opportunities;
CREATE TRIGGER opportunities_mark_reopened
  BEFORE UPDATE OF status ON public.opportunities
  FOR EACH ROW
  EXECUTE FUNCTION public.opportunities_mark_reopened();


-- ═══ 6 · The publisher's answer: "Still open" ═══

CREATE OR REPLACE FUNCTION public.confirm_opportunity_still_open(p_opportunity_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc', now());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  -- Ownership and state in the same statement: only the publisher, only
  -- while the opportunity is open.
  UPDATE public.opportunities o
     SET still_open_confirmed_at = v_now
   WHERE o.id = p_opportunity_id
     AND o.club_id = v_uid
     AND o.status = 'open';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'opportunity_not_open_or_not_yours' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.opportunity_freshness_prompts WHERE opportunity_id = p_opportunity_id;

  -- The question is answered: its notifications leave the list.
  UPDATE public.profile_notifications n
     SET cleared_at = v_now, updated_at = v_now
   WHERE n.recipient_profile_id = v_uid
     AND n.source_entity_id = p_opportunity_id
     AND n.kind IN ('opportunity_still_open_prompt', 'opportunity_still_open_last_call')
     AND n.cleared_at IS NULL;

  RETURN v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_opportunity_still_open(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_opportunity_still_open(uuid) TO authenticated, service_role;


-- ═══ 7 · The daily job ═══

CREATE OR REPLACE FUNCTION public.run_opportunity_freshness(p_now timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := coalesce(p_now, timezone('utc', now()));
  v_closed integer := 0;
  v_reminded integer := 0;
  v_asked integer := 0;
  r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM application_response_settings WHERE freshness_enabled) THEN
    RETURN jsonb_build_object('enabled', false);
  END IF;

  -- Tidy: a question about an opportunity that is no longer open is moot
  -- (the publisher closed it, or the deadline sweep did).
  -- Its notifications leave the publisher's list with it.
  WITH moot AS (
    DELETE FROM opportunity_freshness_prompts fp
     USING opportunities o
     WHERE o.id = fp.opportunity_id
       AND o.status <> 'open'
    RETURNING fp.opportunity_id, fp.publisher_id
  )
  UPDATE profile_notifications n
     SET cleared_at = v_now, updated_at = v_now
    FROM moot m
   WHERE n.recipient_profile_id = m.publisher_id
     AND n.source_entity_id = m.opportunity_id
     AND n.kind IN ('opportunity_still_open_prompt', 'opportunity_still_open_last_call')
     AND n.cleared_at IS NULL;

  -- Close: 7 days with no answer.
  FOR r IN
    SELECT fp.opportunity_id, fp.publisher_id, o.title,
           public.profile_is_hidden(p.is_blocked, p.frozen_minor_at) AS publisher_hidden
      FROM opportunity_freshness_prompts fp
      JOIN opportunities o ON o.id = fp.opportunity_id
      JOIN profiles p ON p.id = fp.publisher_id
     WHERE o.status = 'open'
       AND fp.asked_at <= v_now - interval '7 days'
     ORDER BY fp.asked_at
       FOR UPDATE OF o
  LOOP
    UPDATE opportunities
       SET status = 'closed',
           closed_at = v_now,
           auto_closed_at = v_now,
           closed_reason = 'expired',
           updated_at = v_now
     WHERE id = r.opportunity_id;

    DELETE FROM opportunity_freshness_prompts WHERE opportunity_id = r.opportunity_id;

    UPDATE profile_notifications n
       SET cleared_at = v_now, updated_at = v_now
     WHERE n.recipient_profile_id = r.publisher_id
       AND n.source_entity_id = r.opportunity_id
       AND n.kind IN ('opportunity_still_open_prompt', 'opportunity_still_open_last_call')
       AND n.cleared_at IS NULL;

    IF NOT r.publisher_hidden THEN
      PERFORM public.enqueue_notification(
        r.publisher_id, NULL, 'opportunity_closed_unconfirmed', r.opportunity_id,
        jsonb_build_object('opportunity_id', r.opportunity_id, 'opportunity_title', r.title),
        '/opportunities');
    END IF;
    v_closed := v_closed + 1;
  END LOOP;

  -- Remind: day 6, once.
  FOR r IN
    SELECT fp.opportunity_id, fp.publisher_id, o.title
      FROM opportunity_freshness_prompts fp
      JOIN opportunities o ON o.id = fp.opportunity_id
      JOIN profiles p ON p.id = fp.publisher_id
     WHERE o.status = 'open'
       AND fp.reminded_at IS NULL
       AND fp.asked_at <= v_now - interval '6 days'
       AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
     ORDER BY fp.asked_at
  LOOP
    UPDATE opportunity_freshness_prompts SET reminded_at = v_now WHERE opportunity_id = r.opportunity_id;
    PERFORM public.enqueue_notification(
      r.publisher_id, NULL, 'opportunity_still_open_last_call', r.opportunity_id,
      jsonb_build_object('opportunity_id', r.opportunity_id, 'opportunity_title', r.title),
      '/opportunities');
    v_reminded := v_reminded + 1;
  END LOOP;

  -- Ask: one question at a time per publisher, oldest opportunity first.
  FOR r IN
    WITH due AS (
      SELECT DISTINCT ON (o.club_id)
             o.id, o.club_id, o.title,
             CASE WHEN o.start_date IS NOT NULL AND o.start_date < v_now::date THEN 'start_date' ELSE 'age' END AS reason
        FROM opportunities o
        JOIN profiles p ON p.id = o.club_id
       WHERE o.status = 'open'
         AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
         AND (p.is_test_account = false OR public.is_staging_env())
         AND NOT EXISTS (SELECT 1 FROM opportunity_freshness_prompts x WHERE x.publisher_id = o.club_id)
         AND (
           (o.still_open_confirmed_at IS NULL
             AND ((o.start_date IS NOT NULL AND o.start_date < v_now::date)
                  OR coalesce(o.published_at, o.created_at) <= v_now - interval '60 days'))
           OR
           (o.still_open_confirmed_at IS NOT NULL
             AND o.still_open_confirmed_at <= v_now - interval '60 days')
         )
       ORDER BY o.club_id, coalesce(o.published_at, o.created_at), o.id
    )
    INSERT INTO opportunity_freshness_prompts (opportunity_id, publisher_id, reason, asked_at)
    SELECT d.id, d.club_id, d.reason, v_now FROM due d
    ON CONFLICT (opportunity_id) DO NOTHING
    RETURNING opportunity_id, publisher_id, reason
  LOOP
    PERFORM public.enqueue_notification(
      r.publisher_id, NULL, 'opportunity_still_open_prompt', r.opportunity_id,
      jsonb_build_object(
        'opportunity_id', r.opportunity_id,
        'opportunity_title', (SELECT o.title FROM opportunities o WHERE o.id = r.opportunity_id),
        'reason', r.reason),
      '/opportunities');
    v_asked := v_asked + 1;
  END LOOP;

  RETURN jsonb_build_object('enabled', true, 'closed', v_closed, 'reminded', v_reminded, 'asked', v_asked);
END;
$$;

REVOKE ALL ON FUNCTION public.run_opportunity_freshness(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_opportunity_freshness(timestamptz) TO service_role;


-- ═══ 8 · Schedule ═══

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'opportunity_freshness_daily';
    PERFORM cron.schedule('opportunity_freshness_daily', '45 7 * * *',
      $cron$SELECT public.run_opportunity_freshness();$cron$);
  END IF;
END $$;
