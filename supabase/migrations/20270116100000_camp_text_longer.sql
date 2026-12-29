-- A camp or a scholarship can say more: 600 characters instead of 140
-- (founder 2026-12-29). The dates, the place, the full price, what it includes
-- and the refund terms did not fit, and members decide with that text.
--
-- The limit is by what the campaign promotes and it is checked when it goes
-- live, as before. The table itself now holds up to 2,000 for any campaign, so a
-- draft keeps a text pasted from a website while the brand shortens it or
-- changes what it promotes, and an administrator can correct the kind of a
-- running one. The app saves the kind
-- before it publishes, so save_brand_offer reads it from the row and its
-- signature stays: installed apps keep working, with their 140.
--
-- brand_offer_problem and save_brand_offer are 20261121120000's plus the kind.
-- Needs 20270113100000.
-- Rollback: supabase/rollbacks/20270116100000_camp_text_longer.down.sql
-- Probe: supabase/tests/security/camp_text_longer.probe.sql

ALTER TABLE public.brand_offers DROP CONSTRAINT brand_offers_body_check;
ALTER TABLE public.brand_offers ADD CONSTRAINT brand_offers_body_check
  CHECK (body IS NULL OR char_length(btrim(body)) BETWEEN 1 AND 2000);

CREATE OR REPLACE FUNCTION public.brand_offer_problem(p jsonb)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_countries integer[];
  v_roles text[];
  v_regions text[];
  v_everywhere boolean := coalesce((p->>'everywhere')::boolean, false);
  -- A campaign that asks members to write or to apply needs no store link.
  v_link_optional boolean := coalesce(p->>'objective', 'offer') IN ('ask', 'ambassador');
  -- A camp or a scholarship says dates, place, price and refund terms; the brand's own products and an ambassador search stay short.
  v_body_max integer := CASE WHEN p->>'kind' IS NOT NULL AND coalesce(p->>'objective', 'offer') <> 'ambassador' THEN 600 ELSE 140 END;
BEGIN
  IF coalesce(char_length(btrim(p->>'title')), 0) NOT BETWEEN 1 AND 60 THEN RETURN 'title'; END IF;
  IF coalesce(char_length(btrim(p->>'body')), 0) NOT BETWEEN 1 AND v_body_max THEN RETURN 'body'; END IF;
  IF coalesce(p->>'objective', 'offer') NOT IN ('ask', 'product', 'offer', 'ambassador') THEN RETURN 'objective'; END IF;
  IF NOT (v_link_optional AND p->>'link_url' IS NULL)
     AND (coalesce(p->>'link_url', '') !~ '^https://[^[:space:]]+$' OR char_length(p->>'link_url') > 500) THEN RETURN 'link_url'; END IF;
  IF p->>'image_url' IS NOT NULL AND (p->>'image_url' !~ '^https://[^[:space:]]+$' OR char_length(p->>'image_url') > 500) THEN RETURN 'image_url'; END IF;
  SELECT coalesce(array_agg(x::integer), '{}') INTO v_countries FROM jsonb_array_elements_text(coalesce(p->'country_ids', '[]')) x;
  SELECT coalesce(array_agg(x), '{}') INTO v_regions FROM jsonb_array_elements_text(coalesce(p->'regions', '[]')) x;
  IF cardinality(v_countries) > 30 THEN RETURN 'country_ids'; END IF;
  IF NOT v_everywhere AND cardinality(v_countries) + cardinality(v_regions) < 1 THEN RETURN 'country_ids'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_regions) r WHERE r NOT IN (SELECT DISTINCT c.region FROM public.countries c WHERE c.region IS NOT NULL)) THEN RETURN 'regions'; END IF;
  IF (SELECT count(*) FROM public.countries c WHERE c.id = ANY (v_countries)) <> cardinality(v_countries) THEN RETURN 'country_ids'; END IF;
  SELECT coalesce(array_agg(x), '{}') INTO v_roles FROM jsonb_array_elements_text(coalesce(p->'roles', '[]')) x;
  IF cardinality(v_roles) < 1 OR NOT (v_roles <@ ARRAY['player', 'coach', 'club', 'umpire']::text[]) THEN RETURN 'roles'; END IF;
  IF p->>'perk' IS NOT NULL AND char_length(btrim(p->>'perk')) NOT BETWEEN 1 AND 24 THEN RETURN 'perk'; END IF;
  IF p->>'promo_code' IS NOT NULL AND btrim(p->>'promo_code') !~ '^[A-Za-z0-9_-]{2,30}$' THEN RETURN 'promo_code'; END IF;
  IF p->>'area' IS NOT NULL AND char_length(btrim(p->>'area')) NOT BETWEEN 1 AND 80 THEN RETURN 'area'; END IF;
  IF p->>'ends_at' IS NOT NULL AND (p->>'ends_at')::timestamptz <= now() THEN RETURN 'ends_at'; END IF;
  IF p->>'ends_at' IS NOT NULL AND p->>'starts_at' IS NOT NULL AND (p->>'ends_at')::timestamptz <= (p->>'starts_at')::timestamptz THEN RETURN 'ends_at'; END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.brand_offer_problem(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.brand_offer_problem(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.save_brand_offer(
  p_offer_id uuid,
  p_title text,
  p_body text,
  p_image_url text,
  p_link_url text,
  p_country_ids integer[],
  p_area text,
  p_roles text[],
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_submit boolean DEFAULT false,
  p_everywhere boolean DEFAULT NULL,
  p_regions text[] DEFAULT NULL,
  p_perk text DEFAULT NULL,
  p_promo_code text DEFAULT NULL,
  p_objective text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_brand uuid := public.my_brand_id_or_raise();
  v_offer public.brand_offers;
  v_everywhere boolean;
  v_regions text[];
  v_perk text;
  v_code text;
  v_objective text;
  v_kind text;
  v_roles text[] := coalesce(p_roles, '{}');
  v_live_at timestamptz;
  v_status text;
  v_old_starts timestamptz;
  v_old_ends timestamptz;
  v_knows_window boolean := nullif(btrim(p_objective), '') IS NOT NULL;
  v_start timestamptz;
  v_starts timestamptz := p_starts_at;
  v_ends timestamptz := p_ends_at;
  v_now timestamptz := timezone('utc', now());
  v_fields jsonb := jsonb_build_object(
    'title', nullif(btrim(p_title), ''), 'body', nullif(btrim(p_body), ''),
    'image_url', nullif(btrim(p_image_url), ''), 'link_url', nullif(btrim(p_link_url), ''),
    'country_ids', to_jsonb(coalesce(p_country_ids, '{}')), 'area', nullif(btrim(p_area), ''),
    'roles', to_jsonb(coalesce(p_roles, '{}')), 'starts_at', p_starts_at, 'ends_at', p_ends_at);
  v_problem text;
BEGIN
  -- Reach (2026-11-07): NULL keeps what the offer has, so a client that doesn't
  -- know about Everywhere/regions never resets them on edit.
  IF p_offer_id IS NOT NULL THEN
    SELECT o.everywhere, o.regions, o.perk, o.promo_code, o.objective, o.kind, o.live_at, o.status, o.starts_at, o.ends_at
      INTO v_everywhere, v_regions, v_perk, v_code, v_objective, v_kind, v_live_at, v_status, v_old_starts, v_old_ends FROM public.brand_offers o
     WHERE o.id = p_offer_id AND o.brand_id = v_brand;
  END IF;
  v_everywhere := coalesce(p_everywhere, v_everywhere, false);
  v_regions := coalesce(p_regions, v_regions, '{}');
  -- Perk and code (2026-11-07): NULL keeps the offer's value; '' clears it.
  v_perk := CASE WHEN p_perk IS NULL THEN v_perk ELSE nullif(btrim(p_perk), '') END;
  v_code := CASE WHEN p_promo_code IS NULL THEN v_code ELSE nullif(btrim(p_promo_code), '') END;
  -- Objective (2026-11-21): NULL keeps the campaign's value, so a client that
  -- doesn't know about objectives never resets it; a new campaign is an offer.
  v_objective := coalesce(nullif(btrim(p_objective), ''), v_objective, 'offer');
  -- Only players can be ambassadors.
  IF v_objective = 'ambassador' THEN v_roles := ARRAY['player']; END IF;
  -- The window (founder 2026-11-21): a campaign runs 7 to 15 days and stops by
  -- itself. One day of slack either side covers time zones and an end at the
  -- close of the day.
  IF p_submit THEN
    IF v_status IN ('live', 'paused') AND v_old_ends IS NOT NULL THEN
      -- An edit of a running campaign keeps the window it already has.
      v_start := coalesce(p_starts_at, v_old_starts, v_live_at, v_now);
    ELSE
      -- Going live now (new, a draft, published again after a take-down), or a
      -- live row from before the window existed: the window starts now.
      v_start := greatest(coalesce(p_starts_at, v_now), v_now);
    END IF;
    v_ends := coalesce(p_ends_at, v_start + interval '14 days');
    IF v_ends - v_start < interval '6 days' OR v_ends - v_start > interval '16 days' THEN
      IF v_knows_window THEN
        RAISE EXCEPTION 'campaign_window: 7 to 15 days' USING ERRCODE = 'check_violation';
      END IF;
      -- An installed app build: move its end date into the window.
      v_ends := least(greatest(v_ends, v_start + interval '7 days'), v_start + interval '15 days');
    END IF;
    -- The start of the window is stored, so every later edit counts from the
    -- same day whatever the client sends back.
    v_starts := v_start;
    IF v_objective = 'ambassador' AND NOT coalesce((SELECT b.open_to_partners FROM public.brands b WHERE b.id = v_brand), false) THEN
      RAISE EXCEPTION 'invalid_offer: open_to_partners' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  v_fields := v_fields || jsonb_build_object('everywhere', v_everywhere, 'regions', to_jsonb(v_regions), 'perk', v_perk, 'promo_code', v_code,
    'objective', v_objective, 'kind', v_kind, 'roles', to_jsonb(v_roles), 'starts_at', v_starts, 'ends_at', v_ends);
  IF p_submit THEN
    v_problem := public.brand_offer_problem(v_fields);
    IF v_problem IS NOT NULL THEN RAISE EXCEPTION 'invalid_offer: %', v_problem USING ERRCODE = 'check_violation'; END IF;
    IF v_ends IS NOT NULL AND v_ends <= v_now THEN RAISE EXCEPTION 'offer_expired' USING ERRCODE = 'check_violation'; END IF;
  END IF;

  IF p_offer_id IS NULL THEN
    IF (SELECT count(*) FROM public.brand_offers WHERE brand_id = v_brand AND status <> 'ended') >= 50 THEN
      RAISE EXCEPTION 'too_many_offers' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO public.brand_offers (brand_id, status, title, body, image_url, link_url, country_ids, area, roles, starts_at, ends_at, submitted_at, live_at, everywhere, regions, perk, promo_code, objective)
    VALUES (v_brand, CASE WHEN p_submit THEN 'live' ELSE 'draft' END,
            v_fields->>'title', v_fields->>'body', v_fields->>'image_url', v_fields->>'link_url',
            coalesce(p_country_ids, '{}'), v_fields->>'area', v_roles, v_starts, v_ends,
            CASE WHEN p_submit THEN v_now END, CASE WHEN p_submit THEN v_now END, v_everywhere, v_regions, v_perk, v_code, v_objective)
    RETURNING * INTO v_offer; -- the trigger holds the 5-live limit
    RETURN v_offer.id;
  END IF;

  SELECT * INTO v_offer FROM public.brand_offers WHERE id = p_offer_id AND brand_id = v_brand FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'no_data_found'; END IF;

  IF v_offer.status IN ('draft', 'in_review', 'not_approved') THEN
    UPDATE public.brand_offers SET
      title = v_fields->>'title', body = v_fields->>'body', image_url = v_fields->>'image_url',
      link_url = v_fields->>'link_url', country_ids = coalesce(p_country_ids, '{}'), area = v_fields->>'area',
      roles = v_roles, starts_at = v_starts, ends_at = v_ends,
      everywhere = v_everywhere, regions = v_regions, perk = v_perk, promo_code = v_code, objective = v_objective,
      status = CASE WHEN p_submit THEN 'live' ELSE 'draft' END,
      submitted_at = CASE WHEN p_submit THEN v_now ELSE submitted_at END,
      live_at = CASE WHEN p_submit THEN coalesce(live_at, v_now) ELSE live_at END,
      review_note = CASE WHEN p_submit THEN NULL ELSE review_note END,
      pending = NULL, pending_status = NULL
    WHERE id = v_offer.id; -- the trigger holds the 5-live limit
  ELSIF v_offer.status IN ('live', 'paused') THEN
    IF NOT p_submit THEN RAISE EXCEPTION 'live_edits_publish' USING ERRCODE = 'check_violation'; END IF;
    UPDATE public.brand_offers SET
      title = v_fields->>'title', body = v_fields->>'body', image_url = v_fields->>'image_url',
      link_url = v_fields->>'link_url', country_ids = coalesce(p_country_ids, '{}'), area = v_fields->>'area',
      roles = v_roles, starts_at = v_starts, ends_at = v_ends,
      everywhere = v_everywhere, regions = v_regions, perk = v_perk, promo_code = v_code, objective = v_objective,
      pending = NULL, pending_status = NULL, review_note = NULL, submitted_at = v_now
    WHERE id = v_offer.id;
  ELSE
    RAISE EXCEPTION 'offer_ended' USING ERRCODE = 'check_violation';
  END IF;
  RETURN v_offer.id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_brand_offer(uuid, text, text, text, text, integer[], text, text[], timestamptz, timestamptz, boolean, boolean, text[], text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_brand_offer(uuid, text, text, text, text, integer[], text, text[], timestamptz, timestamptz, boolean, boolean, text[], text, text, text) TO authenticated;
