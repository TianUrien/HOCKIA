-- Rollback for 20261221100000_message_presence.sql
-- Restores the email rule first, then removes what it read. Websites already open
-- keep calling record_presence and only log the failure.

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

DROP FUNCTION IF EXISTS public.record_presence();
DROP TABLE IF EXISTS public.message_presence;
