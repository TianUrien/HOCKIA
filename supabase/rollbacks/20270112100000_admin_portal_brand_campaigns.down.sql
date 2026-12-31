-- Back to before the campaigns page. Loses who looked at each campaign and the
-- reason of a take-down once the brand published again.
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

DROP TRIGGER IF EXISTS brand_offers_needs_look ON public.brand_offers;
DROP FUNCTION IF EXISTS public.admin_mark_brand_campaign_fine(uuid, timestamptz);
DROP FUNCTION IF EXISTS public.admin_get_brand_campaigns();
DROP FUNCTION IF EXISTS public.admin_get_brand_campaign_alert();
DROP FUNCTION IF EXISTS public.brand_offer_look_reason(public.brand_offers);
DROP FUNCTION IF EXISTS public.brand_offers_to_look();
DROP FUNCTION IF EXISTS public.brand_offer_needs_look();
ALTER TABLE public.brand_offers
  DROP COLUMN IF EXISTS needs_look_since,
  DROP COLUMN IF EXISTS looked_at,
  DROP COLUMN IF EXISTS looked_by,
  DROP COLUMN IF EXISTS taken_down_at,
  DROP COLUMN IF EXISTS takedown_reason;
