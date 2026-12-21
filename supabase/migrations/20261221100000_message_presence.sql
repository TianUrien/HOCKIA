-- Presence without statistics, for web members who did not accept cookies.
--
-- enqueue_message_digests skips members with an engagement heartbeat in the last
-- 5 minutes. From the cookie change on, the website sends no heartbeats without a
-- yes, so a member could get "unread messages" by email while reading the chat.
-- record_engagement_heartbeat cannot be reused for them: it also stores a raw row
-- per call, seconds in the app and sessions, which every engagement report reads.
--
-- Now: one row per member, overwritten each time, holding only the last moment
-- they were here, and deleted by the next email batch once it is an hour old (the
-- batch runs every 30 minutes). No history, no session, no device. Nobody can read it through
-- the API and no report reads it; only the email rule does.
--
-- record_engagement_heartbeat is unchanged, so installed apps behave as before.
-- enqueue_message_digests is its live version (equal on staging and production,
-- 2026-12-21) plus that delete and one condition; its grants are kept.
--
-- Rollback: supabase/rollbacks/20261221100000_message_presence.down.sql

CREATE TABLE IF NOT EXISTS public.message_presence (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE public.message_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.message_presence FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.message_presence TO service_role;

COMMENT ON TABLE public.message_presence IS
  'Last moment a web member without cookie consent was here, deleted after about an hour. Only for not emailing people about messages they are reading: never use it for reports or show it to anyone.';

CREATE OR REPLACE FUNCTION public.record_presence()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  INSERT INTO message_presence (user_id, last_seen_at)
  SELECT p.id, now() FROM profiles p WHERE p.id = auth.uid()
  ON CONFLICT (user_id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at;
END;
$$;

REVOKE ALL ON FUNCTION public.record_presence() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_presence() TO authenticated;

COMMENT ON FUNCTION public.record_presence() IS
  'Stamps the caller as here now in message_presence. Stores no statistics.';

CREATE OR REPLACE FUNCTION public.enqueue_message_digests()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_ts TIMESTAMPTZ := timezone('utc', now());
  v_user RECORD;
BEGIN
  -- The rule below needs 5 minutes; nobody's last visit is kept beyond this
  DELETE FROM message_presence WHERE last_seen_at < v_batch_ts - interval '1 hour';

  -- Find users with unread, un-emailed message notifications
  -- who pass all eligibility checks
  FOR v_user IN
    SELECT
      pn.recipient_profile_id AS user_id,
      array_agg(pn.id) AS notif_ids
    FROM profile_notifications pn
    JOIN profiles p ON p.id = pn.recipient_profile_id
    WHERE pn.kind = 'message_received'
      AND pn.read_at IS NULL
      AND pn.cleared_at IS NULL
      AND pn.emailed_at IS NULL
      -- Preference: user opted in
      AND p.notify_messages = true
      -- Not a test account
      AND p.is_test_account = false
      -- Cooldown: no email in last 6 hours
      AND (p.last_message_email_at IS NULL
           OR p.last_message_email_at < v_batch_ts - interval '6 hours')
      -- Activity: not active in last 5 minutes
      -- Uses user_engagement_daily.last_heartbeat_at (heartbeats sent every 30s)
      AND NOT EXISTS (
        SELECT 1 FROM user_engagement_daily ued
        WHERE ued.user_id = pn.recipient_profile_id
          AND ued.date >= CURRENT_DATE
          AND ued.last_heartbeat_at > v_batch_ts - interval '5 minutes'
      )
      -- Web members without cookie consent send no heartbeats, only this
      AND NOT EXISTS (
        SELECT 1 FROM message_presence mp
        WHERE mp.user_id = pn.recipient_profile_id
          AND mp.last_seen_at > v_batch_ts - interval '5 minutes'
      )
    GROUP BY pn.recipient_profile_id
  LOOP
    -- Insert queue row (webhook fires edge function)
    INSERT INTO message_digest_queue (recipient_id, batch_ts, notification_ids)
    VALUES (v_user.user_id, v_batch_ts, v_user.notif_ids);

    -- Mark notifications as emailed
    UPDATE profile_notifications
    SET emailed_at = v_batch_ts
    WHERE id = ANY(v_user.notif_ids);

    -- Update cooldown timestamp
    UPDATE profiles
    SET last_message_email_at = v_batch_ts
    WHERE id = v_user.user_id;
  END LOOP;
END;
$$;
