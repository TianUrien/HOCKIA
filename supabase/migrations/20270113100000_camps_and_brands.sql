-- Camps & brands, slice 1 (founder approved 2026-12-28): a page on phones with
-- the campaigns a member may see, for the next app.
--
-- 1. brand_offers.kind: what the brand promotes. NULL = the brand or its
--    products. It decides the label ("Camp, promoted"), the chip and the safety
--    line. Saved by its own small function, like the need, so an installed app
--    that edits a campaign leaves it alone.
-- 2. get_camps_and_brands(): the page's own read. Same door as the card on
--    Home (brand_offer_eligible_for), plus the kind, what the brand asks for
--    and the day it went live. Members' data never leaves for a brand.
-- 3. get_my_brand_offer_kinds(): the signed-in brand's own, for the editor.
-- 4. camps_page_enabled(): the switch. Off (no row) = today's menu.
--    ON:  INSERT INTO app_settings (key, value) VALUES ('camps_page_enabled', 'true')
--         ON CONFLICT (key) DO UPDATE SET value = 'true';
--    OFF: UPDATE app_settings SET value = 'false' WHERE key = 'camps_page_enabled';
--
-- 5. duplicate_brand_offer() copies the kind; admin_get_brand_campaigns() returns it.
--
-- Not breaking: get_brand_offers_for_me, get_brand_offer_detail,
-- save_brand_offer and get_my_brand_offers are untouched. Needs 20270112100000.
-- Rollback: supabase/rollbacks/20270113100000_camps_and_brands.down.sql
-- Probe: supabase/tests/security/camps_and_brands.probe.sql

ALTER TABLE public.brand_offers ADD COLUMN IF NOT EXISTS kind text
  CONSTRAINT brand_offers_kind_check CHECK (kind IN ('camp', 'scholarship', 'scholarship_advice'));
GRANT SELECT (kind) ON public.brand_offers TO anon, authenticated;

-- A new kind changes the label members read, so the team looks at it again;
-- not when an administrator corrects it, because they are looking at it.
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
             NEW.everywhere, NEW.regions, NEW.country_ids, NEW.area, NEW.roles,
             CASE WHEN public.is_platform_admin() THEN OLD.kind ELSE NEW.kind END)
            IS DISTINCT FROM
            (OLD.title, OLD.body, OLD.image_url, OLD.link_url, OLD.perk, OLD.promo_code, OLD.objective,
             OLD.everywhere, OLD.regions, OLD.country_ids, OLD.area, OLD.roles, OLD.kind) THEN
    NEW.needs_look_since := now();  -- changed after it was looked at
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.brand_offer_needs_look() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_brand_offer_kind(p_offer_id uuid, p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_kind IS NOT NULL AND p_kind NOT IN ('camp', 'scholarship', 'scholarship_advice') THEN
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = 'check_violation';
  END IF;
  -- The brand for its own campaigns; administrators for any.
  UPDATE public.brand_offers SET kind = p_kind
   WHERE id = p_offer_id
     AND (brand_id = (SELECT b.id FROM public.brands b WHERE b.profile_id = (SELECT auth.uid()) AND b.deleted_at IS NULL)
          OR public.is_platform_admin());
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'no_data_found'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_brand_offer_kind(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_brand_offer_kind(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_brand_offer_kinds()
RETURNS TABLE (id uuid, kind text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.id, o.kind
    FROM public.brand_offers o
    JOIN public.brands b ON b.id = o.brand_id
   WHERE b.profile_id = (SELECT auth.uid()) AND b.deleted_at IS NULL AND o.kind IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.get_my_brand_offer_kinds() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_brand_offer_kinds() TO authenticated;

-- "Run again" keeps the kind, or a camp would go out again as a brand, without
-- its label and safety line. Same function as 20261121120000 plus kind.
CREATE OR REPLACE FUNCTION public.duplicate_brand_offer(p_offer_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_brand uuid := public.my_brand_id_or_raise();
  v_id uuid;
BEGIN
  IF (SELECT count(*) FROM public.brand_offers WHERE brand_id = v_brand AND status <> 'ended') >= 50 THEN
    RAISE EXCEPTION 'too_many_offers' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.brand_offers (brand_id, status, title, body, image_url, link_url, country_ids, area, roles, everywhere, regions, perk, promo_code, objective, need, kind)
  SELECT brand_id, 'draft', title, body, image_url, link_url, country_ids, area, roles, everywhere, regions, perk, promo_code, objective, need, kind
    FROM public.brand_offers WHERE id = p_offer_id AND brand_id = v_brand
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'no_data_found'; END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.duplicate_brand_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duplicate_brand_offer(uuid) TO authenticated;

-- Not yet shown first, then the newest. The app keeps two of one brand apart.
CREATE OR REPLACE FUNCTION public.get_camps_and_brands(p_limit integer DEFAULT 50)
RETURNS TABLE (
  id uuid, brand_id uuid, title text, body text, image_url text, link_url text,
  country_ids integer[], area text, roles text[], ends_at timestamptz,
  brand_name text, brand_slug text, brand_logo_url text, brand_category text,
  brand_country_id integer, brand_profile_id uuid, brand_open_to_partners boolean,
  member_country_id integer, everywhere boolean, regions text[], perk text,
  kind text, objective text, live_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := (SELECT auth.uid());
BEGIN
  IF v_me IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT o.id, o.brand_id, o.title, o.body, o.image_url, o.link_url,
         o.country_ids, o.area, o.roles, o.ends_at,
         b.name, b.slug, b.logo_url, b.category, b.country_id, b.profile_id, coalesce(b.open_to_partners, false),
         (SELECT m.base_country_id FROM public.profiles m WHERE m.id = v_me),
         o.everywhere, o.regions, o.perk, o.kind, o.objective, o.live_at
    FROM public.brand_offers o
    JOIN public.brands b ON b.id = o.brand_id
   WHERE o.status = 'live'
     AND public.brand_offer_eligible_for(o, v_me)
   ORDER BY EXISTS (SELECT 1 FROM public.events e
                     WHERE e.user_id = v_me AND e.entity_type = 'brand_offer' AND e.entity_id = o.id
                       AND e.event_name = 'brand_offer_impression'),
            o.live_at DESC NULLS LAST, o.id
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 50);
END;
$$;
REVOKE ALL ON FUNCTION public.get_camps_and_brands(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_camps_and_brands(integer) TO authenticated;

-- The portal's review page says what each campaign promotes. Same as
-- 20270112100000 plus kind.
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
             'link_url', o.link_url, 'perk', o.perk, 'promo_code', o.promo_code, 'objective', o.objective, 'kind', o.kind,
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

CREATE OR REPLACE FUNCTION public.camps_page_enabled()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.app_settings WHERE key = 'camps_page_enabled' AND value = 'true')
$$;
REVOKE ALL ON FUNCTION public.camps_page_enabled() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.camps_page_enabled() TO authenticated;
