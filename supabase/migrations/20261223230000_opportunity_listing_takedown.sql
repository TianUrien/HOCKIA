-- Take a whole opportunity down from the admin portal, and undo it.
--
-- Before: admin_takedown_content('opportunity') removed only the cover photo.
-- A fake or abusive listing stayed up until its publisher was blocked.
--
-- Founder decisions, 2026-12-23:
--   * applicants keep seeing it, as a closed role (works in installed apps);
--   * the publisher is told only when the admin ticks the box, per case;
--   * applicants are not notified, for now.
--
-- What "taken down" means here:
--   * status becomes closed and the row is marked (taken_down_at/by);
--   * nobody but its publisher, its applicants and admins can read it;
--   * closed means no new applications, and the usual close effects run
--     (feed item removed, sent invites expired); applications are untouched;
--   * the publisher cannot reopen it: only an admin can lift the mark;
--   * undo gives it back to the publisher as a closed role (or a draft if it
--     was one). It is never reopened by the undo, because reopening announces
--     the role to members again; the publisher reopens it if they want to.
--
-- Also fixed (found the same day): a takedown that hid nothing still marked
-- every report on the content as resolved. Reports are now resolved only when
-- something was really taken down.
SET search_path = public;

ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS taken_down_at timestamptz,
  ADD COLUMN IF NOT EXISTS taken_down_by uuid;

COMMENT ON COLUMN public.opportunities.taken_down_at IS
  'Set when an admin took the whole listing down (admin_takedown_content, opportunity_listing). Readable only by the publisher, its applicants and admins while set; the publisher cannot reopen it.';

ALTER TABLE public.content_takedowns DROP CONSTRAINT IF EXISTS content_takedowns_content_type_check;
ALTER TABLE public.content_takedowns ADD CONSTRAINT content_takedowns_content_type_check
  CHECK (content_type = ANY (ARRAY['post', 'comment', 'profile_comment', 'feed_item', 'feed_item_comment', 'video', 'opportunity', 'opportunity_listing']));

-- Members who never applied can read a closed role today. Not one taken down.
-- ALTER, not drop and create: the policy is TO authenticated, and recreating it
-- without that clause would make signed-out reads evaluate a function they may
-- not execute, which fails every public read of opportunities.
ALTER POLICY "Members can view closed opportunities" ON public.opportunities
  USING (
    status = 'closed'::public.opportunity_status
    AND taken_down_at IS NULL
    AND public.member_can_view_closed_opportunity(club_id)
  );

DO $check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
     WHERE polrelid = 'public.opportunities'::regclass
       AND polname = 'Members can view closed opportunities'
       AND polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'authenticated')]
  ) THEN
    RAISE EXCEPTION 'The closed-opportunities policy is no longer limited to signed-in members';
  END IF;
END
$check$;

-- The mark is the admin's. A publisher can still edit or delete their closed
-- role, but cannot reopen it or touch the mark.
CREATE OR REPLACE FUNCTION public.guard_opportunity_takedown()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('hockia.admin_listing_action', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.taken_down_at := NULL;
    NEW.taken_down_by := NULL;
    RETURN NEW;
  END IF;

  IF OLD.taken_down_at IS NOT NULL AND NEW.status IS DISTINCT FROM 'closed'::public.opportunity_status THEN
    RAISE EXCEPTION 'This opportunity was removed by Hockia and cannot be reopened'
      USING ERRCODE = 'P0001', HINT = 'opportunity_taken_down';
  END IF;

  NEW.taken_down_at := OLD.taken_down_at;
  NEW.taken_down_by := OLD.taken_down_by;
  RETURN NEW;
END;
$$;

-- Fired by the trigger only; nobody calls it. (A trigger function runs
-- whatever the caller's EXECUTE rights: publishers' updates still pass through it.)
REVOKE ALL ON FUNCTION public.guard_opportunity_takedown() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_opportunity_takedown ON public.opportunities;
CREATE TRIGGER trg_guard_opportunity_takedown
  BEFORE INSERT OR UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.guard_opportunity_takedown();

-- Restated from 20261016200000 with: the opportunity_listing type, the
-- publisher notice for it, and reports resolved only after a real takedown.
-- One more parameter (what the publisher reads), so the old signature goes and
-- the grants are restated. Existing callers name their arguments and still fit.
DROP FUNCTION IF EXISTS public.admin_takedown_content(text, uuid, uuid, text, boolean);

CREATE FUNCTION public.admin_takedown_content(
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
               'compensation', o.compensation, 'contact_email', o.contact_email, 'contact_phone', o.contact_phone,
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

REVOKE ALL ON FUNCTION public.admin_takedown_content(text, uuid, uuid, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_takedown_content(text, uuid, uuid, text, boolean, text) TO authenticated, service_role;

-- Restated from 20261016200000 with the opportunity_listing undo, and a way
-- to tell the publisher their role is theirs to reopen. One more parameter, so
-- the old signature goes and the grants are restated.
DROP FUNCTION IF EXISTS public.admin_restore_content(uuid);

CREATE FUNCTION public.admin_restore_content(p_takedown_id uuid, p_notify_publisher boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  t content_takedowns%ROWTYPE;
  v_was_open boolean;
  v_told boolean := false;
  v_title text;
  v_lang text;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO t FROM content_takedowns WHERE id = p_takedown_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Takedown not found');
  END IF;
  IF t.restored_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Already restored');
  END IF;
  IF t.created_at < timezone('utc', now()) - interval '30 days' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Restore is only possible for 30 days');
  END IF;

  CASE t.content_type
    WHEN 'post' THEN
      UPDATE user_posts SET deleted_at = NULL WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'comment' THEN
      UPDATE post_comments SET deleted_at = NULL WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'feed_item_comment' THEN
      UPDATE feed_item_comments SET deleted_at = NULL WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'profile_comment' THEN
      UPDATE profile_comments SET status = (t.prior->>'status')::public.comment_status
       WHERE id = t.content_id AND status = 'hidden';
    WHEN 'feed_item' THEN
      UPDATE home_feed_items SET deleted_at = NULL, metadata = metadata - 'taken_down'
       WHERE id = t.content_id AND deleted_at = t.created_at;
    WHEN 'video' THEN
      UPDATE home_feed_items SET deleted_at = NULL, metadata = metadata - 'taken_down'
       WHERE item_type = 'video_added' AND metadata->>'video_id' = t.content_id::text AND deleted_at = t.created_at;
      PERFORM set_config('hockia.restoring_content', 'on', true);
      UPDATE player_videos SET status = COALESCE(t.prior->>'status', 'ready'), updated_at = timezone('utc', now())
       WHERE id = t.content_id AND status = 'removed';
      PERFORM set_config('hockia.restoring_content', '', true);
    WHEN 'opportunity' THEN
      UPDATE opportunities SET cover_url = t.prior->>'cover_url'
       WHERE id = t.content_id AND cover_url IS NULL;
    WHEN 'opportunity_listing' THEN
      -- Back to its publisher: a draft if it was one, otherwise closed. Never
      -- reopened here (reopening announces the role again).
      PERFORM set_config('hockia.admin_listing_action', 'on', true);
      UPDATE opportunities
         SET taken_down_at = NULL,
             taken_down_by = NULL,
             status = CASE WHEN t.prior->>'status' = 'draft' THEN 'draft'::public.opportunity_status ELSE status END,
             closed_reason = CASE WHEN t.prior->>'status' = 'closed' THEN t.prior->>'closed_reason' ELSE closed_reason END
       WHERE id = t.content_id AND taken_down_at IS NOT NULL;
      PERFORM set_config('hockia.admin_listing_action', '', true);
  END CASE;

  UPDATE content_takedowns SET restored_at = timezone('utc', now()), restored_by = auth.uid() WHERE id = t.id;
  DELETE FROM profile_notifications
   WHERE kind IN ('content_removed', 'system_announcement') AND source_entity_id = t.id;

  -- A role that was open comes back closed. Unless they are told, its
  -- publisher has no way to know it is theirs to reopen.
  v_was_open := t.content_type = 'opportunity_listing' AND t.prior->>'status' = 'open';
  IF v_was_open AND p_notify_publisher AND t.author_id IS NOT NULL THEN
    BEGIN
      SELECT title INTO v_title FROM opportunities WHERE id = t.content_id;
      SELECT ui_language INTO v_lang FROM profiles WHERE id = t.author_id;
      PERFORM public.enqueue_notification(
        t.author_id, NULL, 'system_announcement'::public.profile_notification_kind, t.id,
        CASE WHEN COALESCE(v_lang, 'en') LIKE 'es%' THEN
          jsonb_build_object(
            'notice', 'listing_restored',
            'title', 'Tu oportunidad está disponible otra vez',
            'summary', format('%s se cerró por error. Puedes reabrirla desde Oportunidades.', COALESCE(v_title, 'Tu oportunidad')))
        ELSE
          jsonb_build_object(
            'notice', 'listing_restored',
            'title', 'Your opportunity is available again',
            'summary', format('%s was closed by mistake. You can reopen it from Opportunities.', COALESCE(v_title, 'Your opportunity')))
        END,
        NULL
      );
      v_told := true;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'restore notification failed: %', SQLERRM;
    END;
  END IF;

  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'restore_content', t.content_type, t.content_id, jsonb_build_object('takedown_id', t.id));

  RETURN jsonb_build_object('success', true, 'was_open', v_was_open, 'told_publisher', v_told);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_restore_content(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_restore_content(uuid, boolean) TO authenticated, service_role;

-- What the admin screen needs to offer "take down" or "undo".
CREATE OR REPLACE FUNCTION public.admin_listing_takedown_state(p_opportunity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_at timestamptz;
  t content_takedowns%ROWTYPE;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT taken_down_at INTO v_at FROM opportunities WHERE id = p_opportunity_id;
  IF v_at IS NULL THEN
    RETURN jsonb_build_object('taken_down', false);
  END IF;

  SELECT * INTO t FROM content_takedowns
   WHERE content_type = 'opportunity_listing' AND content_id = p_opportunity_id AND restored_at IS NULL
   ORDER BY created_at DESC LIMIT 1;

  RETURN jsonb_build_object(
    'taken_down', true,
    'taken_down_at', v_at,
    'takedown_id', t.id,
    'was_status', t.prior->>'status',
    'notified_publisher', COALESCE(t.notified_author, false),
    'restorable', t.id IS NOT NULL AND t.created_at >= timezone('utc', now()) - interval '30 days'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_listing_takedown_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_listing_takedown_state(uuid) TO authenticated;
