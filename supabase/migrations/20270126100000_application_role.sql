-- ============================================================================
-- Two roles in one profile, foundations (2 of 2): applying with the second role
-- ============================================================================
-- Needs 20270125100000 (profile_extra_roles). Nothing is visible yet: nobody
-- has a second role while the door is closed, and for everybody else each rule
-- below gives exactly today's answer.
--
-- 1. opportunity_applications.applied_as and role_facts, written by the SERVER
--    on insert, never by the app (a trigger overwrites whatever is sent).
--    applied_as: NULL = sent with the main role (every application until now).
--    'player' / 'coach' = sent with the second role. role_facts: a copy of that
--    role's facts at that moment, for second-role applications only. It is what
--    the club keeps seeing if the role is removed later.
--    Both ride on the row, so they are hidden with it: the publisher's SELECT
--    policy already refuses an applicant who is blocked, frozen or past the
--    birth-date deadline, and a blocked pair (Legal, 31 December).
-- 2. Who can apply: the member HAS the role the opportunity asks for, main or
--    second (policy and respond_invite). Same answer as before for one role.
-- 3. The team rule (men's / women's) of check_application_eligibility: gender
--    for main-role players as before; the category of the player role for a
--    member whose player role is the second one.
-- 4. get_application_role_facts(ids): for the club's screens. The LIVE row
--    while the role is on, the copy from the moment it is removed, never a mix.
--
-- INSTALLED APPS: unchanged. They ignore the two new columns.
-- Rollback: supabase/rollbacks/20270126100000_application_role.down.sql
-- Probe:    supabase/tests/security/application_role.probe.sql
-- ============================================================================

ALTER TABLE public.opportunity_applications
  ADD COLUMN IF NOT EXISTS applied_as text
    CONSTRAINT opportunity_applications_applied_as_check CHECK (applied_as IN ('player', 'coach')),
  ADD COLUMN IF NOT EXISTS role_facts jsonb,
  ADD CONSTRAINT opportunity_applications_role_facts_check
    CHECK ((applied_as IS NULL) = (role_facts IS NULL));

COMMENT ON COLUMN public.opportunity_applications.applied_as IS
  'NULL = sent with the main role. player / coach = sent with the member''s second role. Server-written.';
COMMENT ON COLUMN public.opportunity_applications.role_facts IS
  'Copy of the second role''s facts when the application was sent. Server-written.';

-- Server-written, whoever inserts (the app, respond_invite, anything later).
CREATE FUNCTION public.set_application_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kind text;
  v_main text;
BEGIN
  NEW.applied_as := NULL;
  NEW.role_facts := NULL;
  SELECT o.opportunity_type::text INTO v_kind FROM public.opportunities o WHERE o.id = NEW.opportunity_id;
  SELECT p.role INTO v_main FROM public.profiles p WHERE p.id = NEW.applicant_id;
  IF v_kind IS NULL OR v_main IS NULL OR v_main = v_kind THEN
    RETURN NEW;
  END IF;
  SELECT x.role, jsonb_strip_nulls(jsonb_build_object(
           'role', x.role,
           'position', x."position",
           'secondary_position', x.secondary_position,
           'playing_category', x.playing_category,
           'coach_specialization', x.coach_specialization,
           'coach_specialization_custom', x.coach_specialization_custom,
           'coach_other_specializations', CASE WHEN x.role = 'coach' THEN to_jsonb(x.coach_other_specializations) END,
           'coaching_categories', to_jsonb(x.coaching_categories),
           'club_id', x.current_world_club_id,
           'club_name', COALESCE(wc.club_name, x.current_club)))
    INTO NEW.applied_as, NEW.role_facts
    FROM public.profile_extra_roles x
    LEFT JOIN public.world_clubs wc ON wc.id = x.current_world_club_id
   WHERE x.profile_id = NEW.applicant_id AND x.role = v_kind AND x.removed_at IS NULL;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.set_application_role() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_set_application_role
  BEFORE INSERT ON public.opportunity_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_application_role();

-- Who can apply: has the role the opportunity asks for, main or second.
DROP POLICY "Applicants can create applications" ON public.opportunity_applications;
CREATE POLICY "Applicants can create applications" ON public.opportunity_applications
  FOR INSERT
  WITH CHECK (
    auth.uid() = applicant_id
    AND EXISTS (
      SELECT 1 FROM public.opportunities o
       WHERE o.id = opportunity_applications.opportunity_id
         AND o.status = 'open'::opportunity_status
         AND o.club_id <> auth.uid()
         AND public.my_roles_include(o.opportunity_type::text))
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
  v_main_role    text;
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

  SELECT nationality_country_id, nationality2_country_id, gender, role
    INTO v_nat1, v_nat2, v_user_gender, v_main_role
  FROM profiles
  WHERE id = NEW.applicant_id;

  -- Two roles (2027-01). A member who applies to PLAY with their SECOND role
  -- (main role not player) has no gender on profiles: a coach's save clears it.
  -- For them, and only for them, the team rule reads the category of the
  -- player role. Main-role players keep the gender rule exactly as before.
  IF v_opp_type = 'player' AND v_main_role IS DISTINCT FROM 'player' THEN
    SELECT CASE WHEN x.playing_category IN ('adult_men', 'boys') THEN 'men'
                WHEN x.playing_category IN ('adult_women', 'girls') THEN 'women'
                ELSE '' END
      INTO v_user_gender
      FROM public.profile_extra_roles x
     WHERE x.profile_id = NEW.applicant_id AND x.role = 'player' AND x.removed_at IS NULL;
  END IF;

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
  -- Main role or second role on (two roles, 2027-01).
  IF NOT public.has_role(v_uid, v_opp.opportunity_type::text) THEN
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

-- For the club's screens: the role facts of second-role applications. The
-- live row while the role is on, the copy from the moment it is removed.
-- The caller is the publisher or the applicant; a hidden applicant and a
-- blocked pair return nothing, as for the application itself.
CREATE FUNCTION public.get_application_role_facts(p_application_ids uuid[])
RETURNS TABLE (application_id uuid, applied_as text, is_live boolean, facts jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.applied_as, x.profile_id IS NOT NULL,
         CASE WHEN x.profile_id IS NULL THEN a.role_facts
              ELSE jsonb_strip_nulls(jsonb_build_object(
                'role', x.role,
                'position', x."position",
                'secondary_position', x.secondary_position,
                'playing_category', x.playing_category,
                'coach_specialization', x.coach_specialization,
                'coach_specialization_custom', x.coach_specialization_custom,
                'coach_other_specializations', CASE WHEN x.role = 'coach' THEN to_jsonb(x.coach_other_specializations) END,
                'coaching_categories', to_jsonb(x.coaching_categories),
                'club_id', x.current_world_club_id,
                'club_name', COALESCE(wc.club_name, x.current_club),
                'club_crest', wc.avatar_url,
                'open', x.open)) END
    FROM public.opportunity_applications a
    JOIN public.opportunities o ON o.id = a.opportunity_id
    LEFT JOIN public.profile_extra_roles x
           ON x.profile_id = a.applicant_id AND x.role = a.applied_as AND x.removed_at IS NULL
    LEFT JOIN public.world_clubs wc ON wc.id = x.current_world_club_id
   WHERE a.id = ANY (p_application_ids[1:200])
     AND a.applied_as IS NOT NULL
     AND (
       a.applicant_id = (SELECT auth.uid())
       OR (o.club_id = (SELECT auth.uid())
           AND NOT public.profile_id_is_uncontactable(a.applicant_id)
           AND NOT public.is_blocked_pair((SELECT auth.uid()), a.applicant_id))
     )
$$;
REVOKE ALL ON FUNCTION public.get_application_role_facts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_application_role_facts(uuid[]) TO authenticated;
