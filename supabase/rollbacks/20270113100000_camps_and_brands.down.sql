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

ALTER TABLE public.brand_offers DROP COLUMN IF EXISTS kind;
