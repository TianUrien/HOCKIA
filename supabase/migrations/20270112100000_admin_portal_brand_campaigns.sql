-- Portal: brand campaigns to look at (founder approved 2026-12-28).
--
-- A campaign goes live the moment a brand publishes it, and nobody was told.
-- Now each one waits to be looked at: when it is published, when what it says
-- or who it reaches changes after somebody looked at it, and when it is
-- published again after being taken down. Pausing, resuming and dates do not
-- count. Members see campaigns exactly as before: this only tells the team.
--
-- brand_offers gets five columns. Members cannot read them (column grants).
--   needs_look_since  since when it waits; NULL = nothing to look at
--   looked_at, looked_by            the last "it is fine"
--   taken_down_at, takedown_reason  the last take-down, kept after the brand
--                                   publishes again (review_note is cleared)
-- reviewed_by / reviewed_at keep meaning what they did: the last take-down.
--
-- Not breaking: save_brand_offer, set_brand_offer_state and every member
-- function are untouched; admin_take_down_brand_offer keeps its signature and
-- admin_list_brand_offers stays for the portal page that is live today.
-- Rollback: supabase/rollbacks/20270112100000_admin_portal_brand_campaigns.down.sql

ALTER TABLE public.brand_offers
  ADD COLUMN IF NOT EXISTS needs_look_since timestamptz,
  ADD COLUMN IF NOT EXISTS looked_at timestamptz,
  ADD COLUMN IF NOT EXISTS looked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS taken_down_at timestamptz,
  ADD COLUMN IF NOT EXISTS takedown_reason text;
CREATE INDEX IF NOT EXISTS brand_offers_looked_by_idx ON public.brand_offers (looked_by) WHERE looked_by IS NOT NULL;

-- What is live or paused today was never looked at; what is down was.
UPDATE public.brand_offers SET needs_look_since = coalesce(live_at, submitted_at, now())
 WHERE status IN ('live', 'paused') AND needs_look_since IS NULL AND looked_at IS NULL;
UPDATE public.brand_offers SET taken_down_at = reviewed_at, takedown_reason = review_note
 WHERE status = 'not_approved' AND taken_down_at IS NULL;

CREATE OR REPLACE FUNCTION public.brand_offer_needs_look()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status NOT IN ('live', 'paused') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR OLD.status NOT IN ('live', 'paused') THEN
    NEW.needs_look_since := now();  -- published, or published again
  ELSIF NEW.needs_look_since IS NULL AND OLD.needs_look_since IS NULL
        AND (NEW.title, NEW.body, NEW.image_url, NEW.link_url, NEW.perk, NEW.promo_code, NEW.objective,
             NEW.everywhere, NEW.regions, NEW.country_ids, NEW.area, NEW.roles)
            IS DISTINCT FROM
            (OLD.title, OLD.body, OLD.image_url, OLD.link_url, OLD.perk, OLD.promo_code, OLD.objective,
             OLD.everywhere, OLD.regions, OLD.country_ids, OLD.area, OLD.roles) THEN
    NEW.needs_look_since := now();  -- changed after it was looked at
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.brand_offer_needs_look() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS brand_offers_needs_look ON public.brand_offers;
CREATE TRIGGER brand_offers_needs_look BEFORE INSERT OR UPDATE ON public.brand_offers
  FOR EACH ROW EXECUTE FUNCTION public.brand_offer_needs_look();

-- The one definition of "to look at", for Hoy and for the page. Hockia's own
-- brand, test accounts and brands nobody can see are left out.
CREATE OR REPLACE FUNCTION public.brand_offers_to_look()
RETURNS SETOF public.brand_offers
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.*
    FROM public.brand_offers o
    JOIN public.brands b ON b.id = o.brand_id
    JOIN public.profiles p ON p.id = b.profile_id
   WHERE o.status = 'live'
     AND o.needs_look_since IS NOT NULL
     AND (o.ends_at IS NULL OR o.ends_at > now())
     AND b.slug IS DISTINCT FROM 'hockia'
     AND NOT coalesce(p.is_test_account, false)
     AND public.brand_is_visible(o.brand_id)
$$;
REVOKE ALL ON FUNCTION public.brand_offers_to_look() FROM PUBLIC, anon, authenticated;

-- Why it waits.
CREATE OR REPLACE FUNCTION public.brand_offer_look_reason(o public.brand_offers)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN o.taken_down_at IS NOT NULL AND (o.looked_at IS NULL OR o.taken_down_at > o.looked_at) THEN 'again'
    WHEN o.looked_at IS NOT NULL THEN 'changed'
    ELSE 'new'
  END
$$;
REVOKE ALL ON FUNCTION public.brand_offer_look_reason(public.brand_offers) FROM PUBLIC, anon, authenticated;

-- Hoy: how many wait, and the oldest one.
CREATE OR REPLACE FUNCTION public.admin_get_brand_campaign_alert()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  WITH w AS (SELECT * FROM public.brand_offers_to_look())
  SELECT jsonb_build_object(
    'read_at', now(),
    'waiting', (SELECT count(*) FROM w),
    'oldest', (SELECT jsonb_build_object(
                 'title', o.title, 'brand', b.name, 'since', o.needs_look_since,
                 'why', public.brand_offer_look_reason(o),
                 'visible', o.starts_at IS NULL OR o.starts_at <= now())
                 FROM w o JOIN public.brands b ON b.id = o.brand_id
                ORDER BY o.needs_look_since, o.id LIMIT 1))
    INTO v;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_brand_campaign_alert() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_brand_campaign_alert() TO authenticated;

-- /admin/offers: the three lists in one read. `version` goes back with "it is
-- fine", so nobody approves a text they did not see.
CREATE OR REPLACE FUNCTION public.admin_get_brand_campaigns()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  WITH waiting AS (SELECT id FROM public.brand_offers_to_look()),
  rows AS (
    SELECT CASE WHEN o.status = 'not_approved' THEN 'down' WHEN w.id IS NOT NULL THEN 'review' ELSE 'live' END AS tab,
           CASE WHEN o.status = 'not_approved' THEN -extract(epoch FROM o.taken_down_at)
                WHEN w.id IS NOT NULL THEN extract(epoch FROM o.needs_look_since)
                ELSE -extract(epoch FROM o.submitted_at) END AS pos,
           jsonb_build_object(
             'id', o.id, 'version', o.updated_at, 'title', o.title, 'body', o.body, 'image_url', o.image_url,
             'link_url', o.link_url, 'perk', o.perk, 'promo_code', o.promo_code, 'objective', o.objective,
             'everywhere', o.everywhere, 'regions', o.regions, 'area', nullif(btrim(o.area), ''), 'roles', o.roles,
             'countries', (SELECT coalesce(jsonb_agg(c.code ORDER BY x.ord), '[]') FROM unnest(o.country_ids) WITH ORDINALITY x(id, ord) JOIN public.countries c ON c.id = x.id),
             'starts_at', o.starts_at, 'ends_at', o.ends_at,
             'since', o.needs_look_since, 'why', CASE WHEN w.id IS NOT NULL THEN public.brand_offer_look_reason(o) END,
             'looked_at', o.looked_at, 'looked_by', (SELECT p.full_name FROM public.profiles p WHERE p.id = o.looked_by),
             'taken_down_at', o.taken_down_at, 'takedown_reason', o.takedown_reason,
             'brand', b.name, 'brand_slug', b.slug, 'brand_language', owner.ui_language,
             'brand_test', coalesce(owner.is_test_account, false),
             'first', NOT EXISTS (SELECT 1 FROM public.brand_offers x WHERE x.brand_id = o.brand_id AND x.id <> o.id AND x.live_at IS NOT NULL)
           ) AS item
      FROM public.brand_offers o
      JOIN public.brands b ON b.id = o.brand_id
      LEFT JOIN public.profiles owner ON owner.id = b.profile_id
      LEFT JOIN waiting w ON w.id = o.id
     WHERE o.status IN ('live', 'not_approved')
  )
  SELECT jsonb_build_object(
    'read_at', now(),
    'review', coalesce(jsonb_agg(r.item ORDER BY r.pos) FILTER (WHERE r.tab = 'review'), '[]'),
    'live', coalesce(jsonb_agg(r.item ORDER BY r.pos) FILTER (WHERE r.tab = 'live'), '[]'),
    'down', coalesce(jsonb_agg(r.item ORDER BY r.pos) FILTER (WHERE r.tab = 'down'), '[]'))
    INTO v FROM rows r;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_brand_campaigns() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_brand_campaigns() TO authenticated;

-- "Está bien": looked at, by whom and when. Refused when the brand changed it
-- in the meantime or it is no longer live.
CREATE OR REPLACE FUNCTION public.admin_mark_brand_campaign_fine(p_offer_id uuid, p_version timestamptz)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_offer public.brand_offers;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  SELECT * INTO v_offer FROM public.brand_offers WHERE id = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'no_data_found'; END IF;
  -- Two taps, or two administrators: it is already done.
  IF v_offer.status = 'live' AND v_offer.needs_look_since IS NULL THEN RETURN; END IF;
  IF v_offer.status <> 'live' OR v_offer.updated_at IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'campaign_changed' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.brand_offers SET needs_look_since = NULL, looked_at = now(), looked_by = (SELECT auth.uid()) WHERE id = v_offer.id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_mark_brand_campaign_fine(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_brand_campaign_fine(uuid, timestamptz) TO authenticated;

-- Taking down also closes the wait and keeps the reason for the next time.
CREATE OR REPLACE FUNCTION public.admin_take_down_brand_offer(p_offer_id uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := (SELECT auth.uid());
  v_offer public.brand_offers;
  v_owner uuid;
  v_now timestamptz := timezone('utc', now());
  v_reason text := nullif(btrim(p_reason), '');
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = 'check_violation'; END IF;
  IF char_length(v_reason) > 500 THEN RAISE EXCEPTION 'reason_too_long' USING ERRCODE = 'check_violation'; END IF;

  SELECT * INTO v_offer FROM public.brand_offers WHERE id = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'no_data_found'; END IF;
  IF v_offer.status NOT IN ('live', 'paused') THEN RAISE EXCEPTION 'not_live' USING ERRCODE = 'check_violation'; END IF;
  SELECT b.profile_id INTO v_owner FROM public.brands b WHERE b.id = v_offer.brand_id;

  UPDATE public.brand_offers SET status = 'not_approved', review_note = v_reason, reviewed_by = v_admin, reviewed_at = v_now,
         needs_look_since = NULL, taken_down_at = v_now, takedown_reason = v_reason,
         pending = NULL, pending_status = NULL
   WHERE id = v_offer.id;

  PERFORM public.enqueue_notification(
    v_owner, NULL, 'brand_offer_not_approved'::public.profile_notification_kind, v_offer.id,
    jsonb_build_object('offer_title', v_offer.title, 'reason', v_reason, 'takedown', true),
    '/dashboard/offers'
  );
  RETURN 'taken_down';
END;
$$;
REVOKE ALL ON FUNCTION public.admin_take_down_brand_offer(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_take_down_brand_offer(uuid, text) TO authenticated;
