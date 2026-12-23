-- Hockia AI: the campaign under an answer fits the question.
--
-- The card under a Hockia AI answer took the member's next campaign whatever
-- the question was about, then said "Shown because you asked about moving":
-- a question about visas could show a stick campaign (iPhone check of release
-- 1.3.30 as a brand, fault 36; UX lead, approved by the founder for this
-- release).
--
-- get_brand_offers_for_me gains an optional p_need:
--   - NULL (the default): exactly as before. Home, and every app build already
--     installed, call it with p_limit alone and get the same rows in the same
--     order.
--   - 'gear' / 'moving_abroad' / 'training_recovery': only campaigns whose own
--     need is that one. A campaign with no need set never matches: the brand
--     category's default is not used here (it says "gear" for most
--     categories, which would be the same fault again).
--   - anything else, 'for_clubs' included: no rows.
-- Eligibility (brand_offer_eligible_for: live, place, role, adult, hidden
-- profiles and blocks) and the order are unchanged.
--
-- An added parameter is a new signature, so the one-argument function is
-- dropped in the same migration: two functions would make a call with p_limit
-- alone ambiguous. get_home_offer_slots-style callers in SQL pass one
-- positional argument and resolve to this one.
--
-- Rollback: supabase/rollbacks/20261220140000_ai_offer_by_need.down.sql
-- Probe: supabase/tests/security/ai_offer_by_need.probe.sql

DROP FUNCTION IF EXISTS public.get_brand_offers_for_me(integer);
CREATE OR REPLACE FUNCTION public.get_brand_offers_for_me(p_limit integer DEFAULT 1, p_need text DEFAULT NULL)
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
  -- A need the card may not ask for (for_clubs, anything unknown): nothing.
  IF p_need IS NOT NULL AND p_need NOT IN ('gear', 'moving_abroad', 'training_recovery') THEN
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
     AND (p_need IS NULL OR o.need = p_need)
   ORDER BY 19 ASC NULLS FIRST, random()
   LIMIT least(greatest(coalesce(p_limit, 1), 1), 50);
END;
$$;
REVOKE ALL ON FUNCTION public.get_brand_offers_for_me(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_brand_offers_for_me(integer, text) TO authenticated;
