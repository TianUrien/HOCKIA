-- Two small faults seen in production on 2026-12-29.
--
-- 1. Application emails that were refused for speed are tried again.
--    When many go out in one batch the provider answers 429 to some, and after
--    the function's own short retries the email was lost. Its queue row also
--    stayed open, and an open row stops every later email about the same
--    application (see _recruiting_notify and the application status trigger).
--    Now the next batch, 30 minutes later, takes a refused one again, up to
--    three times in one day, and finished rows are closed. Only a 429 is sent
--    again: any other failure may have left, and nobody should get it twice.
--    The email is written from the application as it is by then, not as it was.
--    Rows older than a day are closed and never sent.
--
-- 2. An index for "accounts that share a phone or a network" (Seguridad),
--    which read the whole events table for the network half.
--    The build holds writes to events for as long as it takes (a few seconds).
--
-- Not breaking: same function, same grants, no table, column or policy change.
-- No function to deploy.
-- Rollback: supabase/rollbacks/20270111100000_status_email_retry_and_network_index.down.sql

CREATE OR REPLACE FUNCTION public.enqueue_application_status_emails()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_enabled boolean;
  v_batch_ts timestamptz := timezone('utc', now());
  v_user RECORD;
BEGIN
  SELECT s.status_emails_enabled INTO v_enabled FROM application_response_settings s;
  IF NOT coalesce(v_enabled, false) THEN
    RETURN;
  END IF;

  -- 1. An email the provider refused for speed (429) never left: let go of its
  --    notifications, so the batch below takes them again. Three tries, one day.
  WITH refused AS (
    SELECT q.id, q.batch_ts, q.notification_ids
      FROM application_status_email_queue q
     WHERE q.processed_at IS NULL
       AND q.attempts BETWEEN 1 AND 2
       AND q.last_error LIKE 'Resend API error: 429%'
       AND q.created_at > now() - interval '24 hours'
  )
  UPDATE profile_notifications pn
     SET emailed_at = NULL
    FROM refused r
   WHERE pn.id = ANY (r.notification_ids)
     AND pn.emailed_at = r.batch_ts;

  FOR v_user IN
    SELECT pn.recipient_profile_id AS user_id, array_agg(pn.id) AS notif_ids
    FROM profile_notifications pn
    JOIN profiles p ON p.id = pn.recipient_profile_id
    WHERE (
        (pn.kind = 'vacancy_application_status'
         AND pn.metadata->>'status' IN ('shortlisted', 'rejected'))
        -- a club's offer (new or updated) and its withdrawal; an answered or
        -- expired offer changes the row's event and is not picked
        OR (pn.kind = 'recruiting_update'
            AND pn.metadata->>'event' IN ('offer_received', 'offer_withdrawn'))
      )
      AND pn.emailed_at IS NULL
      -- never email legacy backlog rows on arming day
      AND pn.created_at > v_batch_ts - interval '7 days'
      AND p.notify_applications = true
      AND p.email IS NOT NULL
      AND (p.is_test_account = false OR public.is_staging_env())
    GROUP BY pn.recipient_profile_id
  LOOP
    INSERT INTO application_status_email_queue (recipient_id, batch_ts, notification_ids, attempts)
    VALUES (v_user.user_id, v_batch_ts, v_user.notif_ids,
            -- the tries already spent on any of these, so three is the end
            coalesce((SELECT max(q.attempts) FROM application_status_email_queue q
                       WHERE q.recipient_id = v_user.user_id
                         AND q.processed_at IS NULL
                         AND q.attempts BETWEEN 1 AND 2
                         AND q.last_error LIKE 'Resend API error: 429%'
                         AND q.created_at > now() - interval '24 hours'
                         AND q.notification_ids && v_user.notif_ids), 0));

    UPDATE profile_notifications
       SET emailed_at = v_batch_ts
     WHERE id = ANY (v_user.notif_ids);
  END LOOP;

  -- 2. Close what is finished with. An open row holds its notifications: while
  --    it stays open, no later news about that application is emailed. last_error
  --    stays on the row. A row that failed another way is not sent again (it may
  --    have left); one that nobody answered is closed after a day.
  UPDATE application_status_email_queue q
     SET processed_at = now()
   WHERE q.processed_at IS NULL
     AND q.batch_ts < v_batch_ts
     AND (q.attempts > 0 OR q.created_at < now() - interval '24 hours');
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_application_status_emails() FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS events_ip_hash_idx ON public.events (ip_hash) WHERE ip_hash IS NOT NULL;
