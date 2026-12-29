-- Back to 20261119100000: a refused email is not tried again and its row stays open.
DROP INDEX IF EXISTS public.events_ip_hash_idx;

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
    INSERT INTO application_status_email_queue (recipient_id, batch_ts, notification_ids)
    VALUES (v_user.user_id, v_batch_ts, v_user.notif_ids);

    UPDATE profile_notifications
       SET emailed_at = v_batch_ts
     WHERE id = ANY (v_user.notif_ids);
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_application_status_emails() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_onboarding_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc', now());
BEGIN
  -- -----------------------------------------------------------------------
  -- Reminder 1: Users who signed up > 24 hours ago
  -- -----------------------------------------------------------------------
  INSERT INTO onboarding_reminder_queue (recipient_id, reminder_number)
  SELECT p.id, 1
  FROM profiles p
  WHERE p.onboarding_completed = false
    AND p.is_test_account = false
    AND p.email IS NOT NULL
    AND p.created_at < v_now - interval '24 hours'
    -- No previous reminder required for #1
    AND NOT EXISTS (
      SELECT 1 FROM onboarding_reminder_queue orq
      WHERE orq.recipient_id = p.id AND orq.reminder_number = 1
    )
  ON CONFLICT (recipient_id, reminder_number) DO NOTHING;

  -- -----------------------------------------------------------------------
  -- Reminder 2: Users who signed up > 72 hours ago
  --             AND reminder 1 was already processed
  -- -----------------------------------------------------------------------
  INSERT INTO onboarding_reminder_queue (recipient_id, reminder_number)
  SELECT p.id, 2
  FROM profiles p
  WHERE p.onboarding_completed = false
    AND p.is_test_account = false
    AND p.email IS NOT NULL
    AND p.created_at < v_now - interval '72 hours'
    -- Reminder 1 must have been sent (processed)
    AND EXISTS (
      SELECT 1 FROM onboarding_reminder_queue orq
      WHERE orq.recipient_id = p.id
        AND orq.reminder_number = 1
        AND orq.processed_at IS NOT NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM onboarding_reminder_queue orq
      WHERE orq.recipient_id = p.id AND orq.reminder_number = 2
    )
  ON CONFLICT (recipient_id, reminder_number) DO NOTHING;

  -- -----------------------------------------------------------------------
  -- Reminder 3: Users who signed up > 7 days ago
  --             AND reminder 2 was already processed
  -- -----------------------------------------------------------------------
  INSERT INTO onboarding_reminder_queue (recipient_id, reminder_number)
  SELECT p.id, 3
  FROM profiles p
  WHERE p.onboarding_completed = false
    AND p.is_test_account = false
    AND p.email IS NOT NULL
    AND p.created_at < v_now - interval '7 days'
    -- Reminder 2 must have been sent (processed)
    AND EXISTS (
      SELECT 1 FROM onboarding_reminder_queue orq
      WHERE orq.recipient_id = p.id
        AND orq.reminder_number = 2
        AND orq.processed_at IS NOT NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM onboarding_reminder_queue orq
      WHERE orq.recipient_id = p.id AND orq.reminder_number = 3
    )
  ON CONFLICT (recipient_id, reminder_number) DO NOTHING;
END;
$$;
GRANT EXECUTE ON FUNCTION public.enqueue_onboarding_reminders() TO PUBLIC, anon, authenticated;
