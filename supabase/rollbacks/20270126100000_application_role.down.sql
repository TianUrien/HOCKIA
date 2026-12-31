-- Rollback for 20270126100000_application_role.sql. Run BEFORE the rollback of
-- 20270125100000. Applications sent with a second role stay, but nothing says
-- so any more: export applied_as and role_facts first if the door was open.
DROP FUNCTION IF EXISTS public.get_application_role_facts(uuid[]);
DROP TRIGGER IF EXISTS trg_set_application_role ON public.opportunity_applications;
DROP FUNCTION IF EXISTS public.set_application_role();
DROP POLICY IF EXISTS "Applicants can create applications" ON public.opportunity_applications;
CREATE POLICY "Applicants can create applications" ON public.opportunity_applications
  FOR INSERT
  WITH CHECK (
    auth.uid() = applicant_id
    AND EXISTS (
      SELECT 1 FROM public.profiles p
        JOIN public.opportunities o ON o.id = opportunity_applications.opportunity_id
       WHERE p.id = auth.uid()
         AND o.status = 'open'::opportunity_status
         AND o.club_id <> auth.uid()
         AND ((p.role = 'player' AND o.opportunity_type = 'player'::opportunity_type)
           OR (p.role = 'coach' AND o.opportunity_type = 'coach'::opportunity_type)))
  );
CREATE OR REPLACE FUNCTION public.check_application_eligibility()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_eu_required  boolean;
  v_opp_type     opportunity_type;
  v_opp_gender   opportunity_gender;
  v_nat1         integer;
  v_nat2         integer;
  v_user_gender  text;
  v_norm_gender  text;
  v_nat_count    int;
  v_eu_count     int;
  -- EU member states: public.eu_country_ids() (mirrors EU_COUNTRY_CODES in
  -- client/src/hooks/useCountries.ts).
  v_eu_ids       int[] := public.eu_country_ids();
BEGIN
  SELECT eu_passport_required, opportunity_type, gender
    INTO v_eu_required, v_opp_type, v_opp_gender
  FROM opportunities
  WHERE id = NEW.opportunity_id;

  -- Opportunity missing — let the FK constraint surface that, not us.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  SELECT nationality_country_id, nationality2_country_id, gender
    INTO v_nat1, v_nat2, v_user_gender
  FROM profiles
  WHERE id = NEW.applicant_id;

  -- ── Rule A — EU passport ──
  IF v_eu_required IS TRUE THEN
    SELECT count(*), count(*) FILTER (WHERE id = ANY (v_eu_ids))
      INTO v_nat_count, v_eu_count
    FROM countries
    WHERE id = v_nat1 OR id = v_nat2;

    -- Block only when the applicant HAS a nationality and none is EU.
    -- No nationality on file → allowed (the UI nudges them instead).
    IF v_nat_count > 0 AND v_eu_count = 0 THEN
      RAISE EXCEPTION 'This opportunity requires an EU passport.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- ── Rule B — gender / team category (player opportunities only) ──
  IF v_opp_type = 'player'
     AND v_opp_gender IS NOT NULL
     AND v_opp_gender <> 'Mixed' THEN
    v_norm_gender := lower(trim(coalesce(v_user_gender, '')));

    -- Empty gender → allowed (missing data never blocks).
    IF v_norm_gender <> '' THEN
      IF v_opp_gender IN ('Women', 'Girls')
         AND v_norm_gender IN ('men', 'man', 'male') THEN
        RAISE EXCEPTION 'This opportunity is for women''s teams.'
          USING ERRCODE = 'P0001';
      END IF;

      IF v_opp_gender IN ('Men', 'Boys')
         AND v_norm_gender IN ('women', 'woman', 'female') THEN
        RAISE EXCEPTION 'This opportunity is for men''s teams.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.respond_invite(p_invite_id uuid, p_response text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_inv    record;
  v_opp    record;
  v_me     record;
  v_app_id uuid;
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_response NOT IN ('apply', 'decline') THEN
    RAISE EXCEPTION 'Response must be apply or decline' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_inv FROM public.opportunity_invites WHERE id = p_invite_id FOR UPDATE;
  IF v_inv.id IS NULL OR v_inv.player_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Invite not found' USING ERRCODE = '42501';
  END IF;
  IF v_inv.status <> 'sent' THEN
    RAISE EXCEPTION 'This invite has already been answered' USING ERRCODE = 'P0001';
  END IF;

  SELECT o.id, o.status, o.title, o.opportunity_type, o.club_id INTO v_opp
    FROM public.opportunities o WHERE o.id = v_inv.opportunity_id;
  IF v_inv.expires_at <= timezone('utc', now()) OR v_opp.status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'This invite has expired' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, full_name, role INTO v_me FROM public.profiles WHERE id = v_uid;

  IF p_response = 'decline' THEN
    UPDATE public.opportunity_invites
       SET status = 'declined', responded_at = timezone('utc', now())
     WHERE id = v_inv.id;

    PERFORM public._post_recruiting_card(
      v_inv.conversation_id, v_uid,
      format('%s passed on %s.', coalesce(v_me.full_name, 'The player'), v_opp.title),
      jsonb_build_object('type', 'application_event', 'event', 'invite_declined',
                         'invite_id', v_inv.id, 'opportunity_id', v_opp.id));
    PERFORM public._recruiting_notify(
      v_inv.club_id, v_uid, v_inv.id, 'invite_declined',
      format('%s passed on your invite', coalesce(v_me.full_name, 'A player')),
      v_opp.title,
      jsonb_build_object('invite_id', v_inv.id, 'opportunity_id', v_opp.id,
                         'conversation_id', v_inv.conversation_id),
      CASE WHEN v_inv.conversation_id IS NOT NULL THEN '/messages/' || v_inv.conversation_id::text
           ELSE '/dashboard/opportunities/' || v_opp.id::text || '/applicants' END);
    RETURN jsonb_build_object('invite_id', v_inv.id, 'status', 'declined');
  END IF;

  -- apply: the same checks as the Applicants INSERT policy, then a normal pending
  -- application. The link triggers tag it with the invite and mark the invite applied;
  -- check_application_eligibility still runs.
  IF NOT ((v_opp.opportunity_type = 'player' AND v_me.role = 'player')
       OR (v_opp.opportunity_type = 'coach'  AND v_me.role = 'coach')) THEN
    RAISE EXCEPTION 'This role is for a different profile type' USING ERRCODE = 'P0001';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'The note can be up to 1000 characters' USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO public.opportunity_applications (opportunity_id, applicant_id, status, metadata)
    VALUES (v_opp.id, v_uid, 'pending',
            CASE WHEN v_note IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('message', v_note) END)
    RETURNING id INTO v_app_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'You have already applied to this role' USING ERRCODE = 'P0001';
  END;

  RETURN jsonb_build_object('invite_id', v_inv.id, 'status', 'applied', 'application_id', v_app_id);
END;
$$;

ALTER TABLE public.opportunity_applications
  DROP CONSTRAINT IF EXISTS opportunity_applications_role_facts_check,
  DROP COLUMN IF EXISTS role_facts,
  DROP COLUMN IF EXISTS applied_as;
