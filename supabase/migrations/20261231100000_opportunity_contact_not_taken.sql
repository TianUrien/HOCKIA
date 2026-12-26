-- An opportunity no longer takes a contact email or phone.
-- Founder 2026-12-26 (opportunity-contact-details-spec.md): players apply and
-- write in the chat, nobody had added one since October, and anyone could read
-- them through the API without an account.
--
-- The two columns stay: installed apps read every column of an opportunity in
-- one request and save into these two. Whatever they send is not kept.
-- What is already stored is cleared by the next file (20261231110000), which
-- cannot be undone.

BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.ignore_opportunity_contact()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  -- An update leaves what is stored as it is: only the clearing removes it.
  NEW.contact_email := CASE WHEN TG_OP = 'UPDATE' THEN OLD.contact_email END;
  NEW.contact_phone := CASE WHEN TG_OP = 'UPDATE' THEN OLD.contact_phone END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ignore_opportunity_contact() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ignore_opportunity_contact ON public.opportunities;
CREATE TRIGGER trg_ignore_opportunity_contact BEFORE INSERT OR UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.ignore_opportunity_contact();

COMMENT ON COLUMN public.opportunities.contact_email IS 'Retired 2026-12-26: never filled again. Installed apps still ask for it, so it stays.';
COMMENT ON COLUMN public.opportunities.contact_phone IS 'Retired 2026-12-26: never filled again. Installed apps still ask for it, so it stays.';

-- The copy kept when a listing is taken down no longer carries them.
CREATE OR REPLACE FUNCTION public.admin_takedown_content(
  p_content_type text,
  p_content_id uuid,
  p_report_id uuid DEFAULT NULL,
  p_admin_note text DEFAULT NULL,
  p_notify_author boolean DEFAULT false,
  -- What the publisher reads as the reason. p_admin_note never leaves the audit log.
  p_author_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_found boolean := false;
  v_author uuid;
  v_prior jsonb := '{}'::jsonb;
  v_status text;
  v_closed_reason text;
  v_title text;
  v_lang text;
  v_snapshot jsonb;
  v_reason text := NULLIF(btrim(COALESCE(p_author_message, '')), '');
  v_takedown uuid;
  v_resolved integer := 0;
  v_report_type text := CASE WHEN p_content_type = 'opportunity_listing' THEN 'opportunity' ELSE p_content_type END;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  CASE p_content_type
    WHEN 'post' THEN
      UPDATE user_posts SET deleted_at = v_now WHERE id = p_content_id AND deleted_at IS NULL RETURNING author_id INTO v_author;
      v_found := FOUND;
    WHEN 'comment' THEN
      UPDATE post_comments SET deleted_at = v_now WHERE id = p_content_id AND deleted_at IS NULL RETURNING author_id INTO v_author;
      v_found := FOUND;
    WHEN 'feed_item_comment' THEN
      UPDATE feed_item_comments SET deleted_at = v_now WHERE id = p_content_id AND deleted_at IS NULL RETURNING author_id INTO v_author;
      v_found := FOUND;
    WHEN 'profile_comment' THEN
      SELECT status::text, author_profile_id INTO v_status, v_author FROM profile_comments WHERE id = p_content_id;
      IF v_status IS NOT NULL AND v_status NOT IN ('hidden', 'deleted') THEN
        UPDATE profile_comments SET status = 'hidden' WHERE id = p_content_id;
        v_found := true;
        v_prior := jsonb_build_object('status', v_status);
      END IF;
    WHEN 'feed_item' THEN
      SELECT author_profile_id INTO v_author FROM home_feed_items WHERE id = p_content_id;
      UPDATE home_feed_items
         SET deleted_at = v_now, metadata = metadata || jsonb_build_object('taken_down', true)
       WHERE id = p_content_id AND deleted_at IS NULL;
      v_found := FOUND;
    WHEN 'video' THEN
      SELECT status, user_id INTO v_status, v_author FROM player_videos WHERE id = p_content_id;
      IF v_status IS NOT NULL AND v_status <> 'removed' THEN
        UPDATE player_videos SET status = 'removed', updated_at = v_now WHERE id = p_content_id;
        UPDATE home_feed_items
           SET deleted_at = v_now, metadata = metadata || jsonb_build_object('taken_down', true)
         WHERE item_type = 'video_added' AND metadata->>'video_id' = p_content_id::text AND deleted_at IS NULL;
        v_found := true;
        v_prior := jsonb_build_object('status', v_status);
      END IF;
    WHEN 'opportunity' THEN
      -- A role's cover photo comes down; the role itself stays as the recruiter left it.
      SELECT cover_url, club_id INTO v_status, v_author FROM opportunities WHERE id = p_content_id;
      IF v_status IS NOT NULL THEN
        UPDATE opportunities SET cover_url = NULL WHERE id = p_content_id;
        v_found := true;
        v_prior := jsonb_build_object('cover_url', v_status);
      END IF;
    WHEN 'opportunity_listing' THEN
      -- The whole role comes down. Already taken down -> nothing to do.
      IF p_notify_author AND v_reason IS NULL THEN
        RAISE EXCEPTION 'Telling the publisher needs the reason they will read';
      END IF;
      -- A copy of what the listing said goes into the takedown record: its
      -- publisher can still edit or delete the row afterwards.
      SELECT o.status::text, o.club_id, o.closed_reason, o.title,
             jsonb_build_object(
               'title', o.title, 'description', o.description, 'organization_name', o.organization_name,
               'opportunity_type', o.opportunity_type, 'position', o.position, 'gender', o.gender,
               'location_city', o.location_city, 'location_country', o.location_country,
               'requirements', o.requirements, 'benefits', o.benefits, 'custom_benefits', o.custom_benefits,
               'compensation', o.compensation,
               'published_at', o.published_at, 'created_at', o.created_at)
        INTO v_status, v_author, v_closed_reason, v_title, v_snapshot
        FROM opportunities o
       WHERE o.id = p_content_id AND o.taken_down_at IS NULL
         FOR UPDATE;
      IF v_status IS NOT NULL THEN
        PERFORM set_config('hockia.admin_listing_action', 'on', true);
        UPDATE opportunities
           SET status = 'closed',
               closed_reason = CASE WHEN v_status = 'closed' THEN closed_reason ELSE NULL END,
               taken_down_at = v_now,
               taken_down_by = auth.uid()
         WHERE id = p_content_id;
        PERFORM set_config('hockia.admin_listing_action', '', true);
        v_found := true;
        v_prior := jsonb_build_object('status', v_status, 'closed_reason', v_closed_reason, 'snapshot', v_snapshot);
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported content type: %', p_content_type;
  END CASE;

  IF v_found THEN
    INSERT INTO content_takedowns (content_type, content_id, author_id, admin_id, prior, notified_author, created_at)
    VALUES (p_content_type, p_content_id, v_author, auth.uid(), v_prior, p_notify_author AND v_author IS NOT NULL, v_now)
    RETURNING id INTO v_takedown;

    IF p_notify_author AND v_author IS NOT NULL THEN
      BEGIN
        IF p_content_type = 'opportunity_listing' THEN
          -- Installed apps read content_removed as "your comment was
          -- removed". An announcement carries its own words, in the
          -- publisher's language, and reads right in every build.
          SELECT ui_language INTO v_lang FROM profiles WHERE id = v_author;
          IF right(v_reason, 1) NOT IN ('.', '!', '?') THEN
            v_reason := v_reason || '.';
          END IF;
          PERFORM public.enqueue_notification(
            v_author, NULL, 'system_announcement'::public.profile_notification_kind, v_takedown,
            CASE WHEN COALESCE(v_lang, 'en') LIKE 'es%' THEN
              jsonb_build_object(
                'notice', 'listing_removed',
                'title', 'Quitamos una de tus oportunidades',
                'summary', format('%s ya no está visible en Hockia. Motivo: %s Si crees que es un error, escríbenos a team@inhockia.com', COALESCE(v_title, 'Tu oportunidad'), v_reason))
            ELSE
              jsonb_build_object(
                'notice', 'listing_removed',
                'title', 'We removed one of your opportunities',
                'summary', format('%s is no longer visible on Hockia. Reason: %s If you think this is a mistake, write to team@inhockia.com', COALESCE(v_title, 'Your opportunity'), v_reason))
            END,
            NULL
          );
        ELSE
          PERFORM public.enqueue_notification(
            v_author, NULL, 'content_removed'::public.profile_notification_kind, v_takedown,
            jsonb_build_object('content_type', p_content_type), NULL
          );
        END IF;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'takedown notification failed: %', SQLERRM;
      END;
    END IF;

    -- Every open report on this target is settled by the takedown, and only
    -- by a takedown that really happened.
    UPDATE user_reports
       SET status = 'resolved', reviewed_by = auth.uid(), reviewed_at = now()
     WHERE (content_type = v_report_type AND content_id = p_content_id AND status IN ('pending', 'reviewed'))
        OR (p_report_id IS NOT NULL AND id = p_report_id);
    GET DIAGNOSTICS v_resolved = ROW_COUNT;
  END IF;

  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'takedown_content', p_content_type, p_content_id,
          jsonb_build_object('report_id', p_report_id, 'admin_note', p_admin_note, 'author_message', p_author_message, 'was_visible', v_found,
                             'takedown_id', v_takedown, 'notified_author', p_notify_author, 'reports_resolved', v_resolved));

  RETURN jsonb_build_object('success', true, 'taken_down', v_found, 'takedown_id', v_takedown, 'reports_resolved', v_resolved);
END;
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;
