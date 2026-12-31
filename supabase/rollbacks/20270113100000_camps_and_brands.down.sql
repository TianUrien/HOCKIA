-- Back to before Camps & brands. Turn the switch off first: an app that shows
-- the page cannot read it after this. Loses the kind of every campaign.
DELETE FROM public.app_settings WHERE key = 'camps_page_enabled';
DROP FUNCTION IF EXISTS public.camps_page_enabled();
DROP FUNCTION IF EXISTS public.get_camps_and_brands(integer);
DROP FUNCTION IF EXISTS public.get_my_brand_offer_kinds();
DROP FUNCTION IF EXISTS public.set_brand_offer_kind(uuid, text);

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
  INSERT INTO public.brand_offers (brand_id, status, title, body, image_url, link_url, country_ids, area, roles, everywhere, regions, perk, promo_code, objective, need)
  SELECT brand_id, 'draft', title, body, image_url, link_url, country_ids, area, roles, everywhere, regions, perk, promo_code, objective, need
    FROM public.brand_offers WHERE id = p_offer_id AND brand_id = v_brand
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'no_data_found'; END IF;
  RETURN v_id;
END;
$$;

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

ALTER TABLE public.brand_offers DROP COLUMN IF EXISTS kind;
