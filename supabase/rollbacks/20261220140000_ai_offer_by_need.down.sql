-- Rollback for 20261220140000_ai_offer_by_need.sql
-- Restores the one-argument function from 20261107150000_brand_offer_perk_code.sql.
-- No data was changed. A client that passes p_need would get an error after
-- this: roll the client back first.

DROP FUNCTION IF EXISTS public.get_brand_offers_for_me(integer, text);
CREATE OR REPLACE FUNCTION public.get_brand_offers_for_me(p_limit integer DEFAULT 1)
RETURNS TABLE (
  id uuid, brand_id uuid, title text, body text, image_url text, link_url text,
  country_ids integer[], area text, roles text[], ends_at timestamptz,
  brand_name text, brand_slug text, brand_logo_url text, brand_category text,
  brand_country_id integer, brand_profile_id uuid, brand_open_to_partners boolean,
  member_country_id integer, last_shown_at timestamptz, everywhere boolean, regions text[], perk text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := (SELECT auth.uid());
BEGIN
  IF v_me IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT o.id, o.brand_id, o.title, o.body, o.image_url, o.link_url,
         o.country_ids, o.area, o.roles, o.ends_at,
         b.name, b.slug, b.logo_url, b.category, b.country_id, b.profile_id, coalesce(b.open_to_partners, false),
         (SELECT m.base_country_id FROM public.profiles m WHERE m.id = v_me),
         (SELECT max(e.created_at) FROM public.events e
           WHERE e.user_id = v_me AND e.entity_type = 'brand_offer' AND e.entity_id = o.id
             AND e.event_name = 'brand_offer_impression'),
         o.everywhere, o.regions, o.perk
    FROM public.brand_offers o
    JOIN public.brands b ON b.id = o.brand_id
   WHERE o.status = 'live'
     AND public.brand_offer_eligible_for(o, v_me)
   ORDER BY 19 ASC NULLS FIRST, random()
   LIMIT least(greatest(coalesce(p_limit, 1), 1), 50);
END;
$$;
REVOKE ALL ON FUNCTION public.get_brand_offers_for_me(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_brand_offers_for_me(integer) TO authenticated;
