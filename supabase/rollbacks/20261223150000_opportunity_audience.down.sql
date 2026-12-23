-- Rollback of 20261223150000_opportunity_audience.sql.
-- Puts back the announcement to every onboarded member of the opening's role
-- and removes the audience rule. Deploy notify-vacancy from the commit before
-- slice 1 FIRST: the newer one calls opportunity_audience and, without it,
-- mails nobody. send-push can stay: without quiet rows its new line does nothing.
-- Activity rows already written keep their metadata.quiet flag; harmless.

CREATE OR REPLACE FUNCTION public.handle_opportunity_published_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  now_ts timestamptz := timezone('utc', now());
  v_club_name text;
BEGIN
  -- Only fire when status transitions to 'open'
  IF TG_OP = 'INSERT' THEN
    IF NEW.status != 'open' THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status != 'open' OR OLD.status IS NOT DISTINCT FROM 'open' THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Founder ruling E: announce a role only the FIRST time it is published.
  -- A reopen / renewal finds the marker row already there and stops here.
  INSERT INTO public.opportunity_first_publications (opportunity_id, first_published_at)
  VALUES (NEW.id, now_ts)
  ON CONFLICT (opportunity_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- Get the publishing club's name for notification metadata
  SELECT full_name INTO v_club_name
  FROM public.profiles
  WHERE id = NEW.club_id;

  -- Bulk insert: one notification per eligible player/coach
  INSERT INTO public.profile_notifications (
    recipient_profile_id,
    actor_profile_id,
    kind,
    source_entity_id,
    metadata,
    target_url,
    created_at,
    updated_at
  )
  SELECT
    p.id,
    NEW.club_id,
    'opportunity_published'::public.profile_notification_kind,
    NEW.id,
    jsonb_build_object(
      'opportunity_id', NEW.id,
      'opportunity_title', NEW.title,
      'club_id', NEW.club_id,
      'club_name', coalesce(v_club_name, 'A club'),
      'opportunity_type', NEW.opportunity_type::text,
      'position', NEW.position::text,
      'location_city', NEW.location_city,
      'location_country', NEW.location_country
    ),
    '/opportunities/' || NEW.id::text,
    now_ts,
    now_ts
  FROM public.profiles p
  WHERE p.role = NEW.opportunity_type::text
    AND p.onboarding_completed = true
    -- Test accounts are eligible ONLY on staging (house pattern), so the
    -- notification fan-out is QA-able there; on prod this is is_test_account=false.
    AND (p.is_test_account = false OR public.is_staging_env())
    AND p.id != NEW.club_id
  ON CONFLICT (recipient_profile_id, kind, source_entity_id)
    WHERE source_entity_id IS NOT NULL
  DO NOTHING;

  RETURN NEW;
END;
$function$;

DROP FUNCTION IF EXISTS public.opportunity_audience(uuid);
DROP FUNCTION IF EXISTS public.opportunity_audience_tier(text, text, text, boolean, text, text, text, text, integer, integer);
