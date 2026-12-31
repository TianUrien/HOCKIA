-- ============================================================================
-- Two roles: fit reads the role the opportunity asks for
-- ============================================================================
-- Needs 20270125100000 (profile_extra_roles) and 20270124100000 (the coach
-- branch of compute_club_fit).
--
-- When the opportunity asks for a role that is the applicant's SECOND one
-- (a coach who applies to play, a player who applies to coach), fit compares
-- that role's facts: its positions or specialization(s), its category, the
-- league of ITS club and ITS open flag. Before this, such a person would be
-- compared with the facts of their main role, which belong to the other kind.
--
-- For a person whose main role is the opportunity's kind, the function takes
-- exactly the old path: every application until now.
-- `components` keeps its shape, so installed apps are not affected.
--
-- No fit of the wrong kind (design, 31 December): when the person has NO role
-- of the opportunity's kind, the answer is grey with no points and
-- components.not_applicable = true, so no badge appears. That covers a role
-- removed after applying (the club keeps the copy of what was sent, with a
-- note instead of the fit card) and a player seen under a coaching
-- opportunity, where the app already showed no label.
--
-- Rollback: supabase/rollbacks/20270127100000_club_fit_second_role.down.sql
-- Probe:    supabase/tests/security/club_fit_second_role.probe.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.compute_club_fit(p_owner_id uuid, p_player_id uuid, p_target text, p_region text, p_opportunity_id uuid)
 RETURNS TABLE(score numeric, state text, components jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_player          RECORD;
  v_owner           RECORD;
  v_player_band     INTEGER;
  v_viewer_band     INTEGER;
  v_gender_match    NUMERIC;
  v_proximity       NUMERIC;
  v_availability    NUMERIC;
  v_is_open         BOOLEAN;
  v_score           NUMERIC;
  v_state           TEXT;
  v_band_distance   NUMERIC;
  -- position (round 5)
  v_role_type       TEXT;
  v_role_position   TEXT;
  v_role_required   BOOLEAN := FALSE;
  v_cand_primary    TEXT;
  v_cand_secondary  TEXT;
  v_position_match  NUMERIC;
  v_components      JSONB;
  -- category (round 6)
  v_cat_target      TEXT;
  v_category_miss   BOOLEAN := FALSE;
  -- a coaching opportunity reads the coach's own facts (2026-12-31)
  v_coach_kind      BOOLEAN := FALSE;
  v_other_specs     TEXT[];
  -- the applicant's second role, when the opportunity asks for it (2027-01)
  v_x               RECORD;
BEGIN
  -- Fit is recruiters-only: the caller must be the owner it asks about, and a
  -- club or a coach who recruits for a team. Anyone else gets no row at all —
  -- not a zero, not an error — so nothing about a player's fit leaks.
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_owner_id THEN
    RETURN;
  END IF;
  IF NOT public.is_recruiter(auth.uid()) THEN
    RETURN;
  END IF;

  SELECT
    p.playing_category,
    p.current_world_club_id,
    p.open_to_play,
    p.open_to_coach,
    p.open_to_opportunities,
    p.role,
    p.position,
    p.secondary_position,
    p.coach_specialization,
    p.coaching_categories,
    p.coach_other_specializations
  INTO v_player
  FROM public.profiles p
  WHERE p.id = p_player_id;

  IF NOT FOUND THEN
    -- Player doesn't exist → return zeroed row instead of NULL so the
    -- caller can distinguish "no data" from "low score".
    RETURN QUERY SELECT
      0::NUMERIC,
      'grey'::TEXT,
      jsonb_build_object(
        'gender_match', 0,
        'competition_proximity', 0,
        'availability', 0
      );
    RETURN;
  END IF;

  SELECT current_world_club_id INTO v_owner
  FROM public.profiles
  WHERE id = p_owner_id;

  -- The opportunity, when the context is tied to one. Read with the caller's
  -- rights: the recruiter can read the roles it recruits for. Read first,
  -- because its kind decides which facts of the candidate are compared.
  IF p_opportunity_id IS NOT NULL THEN
    SELECT o.opportunity_type::text, o.position::text, COALESCE(o.position_required, FALSE)
      INTO v_role_type, v_role_position, v_role_required
      FROM public.opportunities o
     WHERE o.id = p_opportunity_id;
  END IF;
  v_coach_kind := COALESCE(v_role_type = 'coach', FALSE);

  -- Two roles. The opportunity asks for a role that is this person's SECOND
  -- one: every fact below comes from that role (its positions or
  -- specialization, its category, ITS club, ITS open flag), never from the
  -- main role. Read through the public read, so a role that is off or a
  -- profile the caller may not see, is treated as no role of that kind:
  -- there is no fit to give (grey, not_applicable).
  IF v_role_type IS NOT NULL AND v_player.role IS DISTINCT FROM v_role_type THEN
    SELECT * INTO v_x FROM public.get_profile_extra_roles(ARRAY[p_player_id]) g WHERE g.role = v_role_type;
    IF FOUND THEN
      v_player.playing_category            := v_x.playing_category;
      v_player.position                    := v_x."position";
      v_player.secondary_position          := v_x.secondary_position;
      v_player.coach_specialization        := v_x.coach_specialization;
      v_player.coaching_categories         := v_x.coaching_categories;
      v_player.coach_other_specializations := v_x.coach_other_specializations;
      -- The level is the league of THAT role's club only (never the Journey,
      -- never the main role's club).
      v_player.current_world_club_id       := v_x.club_id;
      v_player.open_to_play                := v_x.open AND v_role_type = 'player';
      v_player.open_to_coach               := v_x.open AND v_role_type = 'coach';
      v_player.open_to_opportunities       := FALSE;
    ELSE
      -- The person has no role of the opportunity's kind (never had it, or
      -- removed it after applying): there is no fit to give. Before, the
      -- facts of the other kind were compared, which says nothing true.
      -- Grey with no points, the same answer as for a profile that is not
      -- there: grey shows no badge in any list, batch or email, and the
      -- wrappers that store the result keep working (they need a row).
      RETURN QUERY SELECT
        0::NUMERIC,
        'grey'::TEXT,
        jsonb_build_object(
          'gender_match', 0,
          'competition_proximity', 0,
          'availability', 0,
          'not_applicable', TRUE
        );
      RETURN;
    END IF;
  END IF;

  -- Gender match: 1 if player's category falls in the target's allowed
  -- set, else 0. Null target (no context resolution) → 0.
  -- Round 6: a raw youth target reads as its side (Boys → Men, Girls → Women)
  -- so it is never "no match" for everyone.
  v_cat_target := CASE p_target WHEN 'Boys' THEN 'Men' WHEN 'Girls' THEN 'Women' ELSE p_target END;
  IF v_coach_kind THEN
    -- A coach has no playing category: the categories they coach decide.
    -- 'any' takes every team. No match, or none on the profile: the points
    -- are not given.
    v_gender_match := CASE WHEN EXISTS (
        SELECT 1 FROM unnest(COALESCE(v_player.coaching_categories, '{}'::text[])) AS c(v)
         WHERE c.v = 'any' OR public._target_accepts_category(v_cat_target, c.v)
      ) THEN 1 ELSE 0 END;
  ELSE
    v_gender_match := CASE WHEN public._target_accepts_category(v_cat_target, v_player.playing_category) THEN 1 ELSE 0 END;
  END IF;

  -- Category cap (round 6): a CONFIRMED category mismatch — the player has a
  -- playing category and the role's team does not take it (women on a Men's
  -- role, men on a Women's role) — is a no-chip miss, like a wrong position
  -- on a goalkeeper role. Mixed takes every category. Youth targets follow
  -- the same side (Boys → Men's pool: adult_men / boys / mixed; Girls →
  -- Women's pool: adult_women / girls / mixed). No category on the profile
  -- is honest absence: weight only, never capped for that reason.
  -- Never for a coaching opportunity: the cap is about who can play in a
  -- team, and a coach of women's teams can coach men.
  IF NOT v_coach_kind
     AND v_cat_target IN ('Men', 'Women')
     AND NULLIF(btrim(v_player.playing_category), '') IS NOT NULL
     AND NOT public._target_accepts_category(v_cat_target, v_player.playing_category) THEN
    v_category_miss := TRUE;
  END IF;

  -- Competition proximity via curated 1..10 level_band_global.
  -- A coach: the league of their club for the opportunity's team (the other
  -- one when the club has a single league).
  v_player_band := CASE WHEN v_coach_kind
    THEN public._club_level_band(v_player.current_world_club_id, v_cat_target)
    ELSE public._player_level_band(v_player.current_world_club_id, v_player.playing_category) END;
  v_viewer_band := public._club_level_band(v_owner.current_world_club_id, p_target);
  IF v_player_band IS NULL OR v_viewer_band IS NULL THEN
    v_proximity := 0;
  ELSE
    v_band_distance := ABS(v_player_band - v_viewer_band);
    v_proximity := GREATEST(0, 1 - v_band_distance / 4.0);
  END IF;

  -- Availability = the open flag only. Activity / last-seen is never part of
  -- fit (founder ruling 2026-10-11): its weight moved to the open flag.
  -- With an opportunity, the flag of its own kind; without one, any of them
  -- as before.
  v_is_open := COALESCE(v_player.open_to_opportunities, FALSE)
            OR (COALESCE(v_player.open_to_play, FALSE) AND NOT v_coach_kind)
            OR (COALESCE(v_player.open_to_coach, FALSE) AND (v_coach_kind OR v_role_type IS NULL));
  v_availability := CASE WHEN v_is_open THEN 1 ELSE 0 END;

  -- Position: the role's position (only when the context is tied to a role
  -- that has one) vs the candidate's.
  IF v_role_position IS NOT NULL THEN
    IF v_role_type = 'coach' THEN
      v_cand_primary := CASE WHEN v_player.coach_specialization = 'other' THEN 'other_coach'
                             ELSE NULLIF(btrim(v_player.coach_specialization), '') END;
      -- One of the other specializations counts like a second position.
      v_other_specs := COALESCE(v_player.coach_other_specializations, '{}'::text[]);
      v_cand_secondary := CASE WHEN v_role_position = ANY (v_other_specs) THEN v_role_position END;
    ELSE
      v_cand_primary := NULLIF(lower(btrim(v_player.position)), '');
      v_cand_secondary := NULLIF(lower(btrim(v_player.secondary_position)), '');
    END IF;

    v_position_match := CASE
      WHEN v_cand_primary = v_role_position THEN 1
      WHEN v_cand_secondary = v_role_position THEN 0.5
      ELSE 0
    END;

    v_score := LEAST(1, GREATEST(0,
      0.30  * v_proximity +
      0.225 * v_gender_match +
      0.225 * v_availability +
      0.25  * v_position_match
    ));

    IF v_position_match < 1 THEN
      -- Not the primary position → never "Strong".
      v_score := LEAST(v_score, 0.65);
      -- A CONFIRMED wrong position (the candidate has one, and it is neither
      -- primary nor secondary) on a goalkeeper role or a position-required
      -- role → no chip.
      IF v_position_match = 0 AND v_cand_primary IS NOT NULL
         AND (v_role_position = 'goalkeeper' OR v_role_required) THEN
        v_score := LEAST(v_score, 0.39);
      END IF;
    END IF;
  ELSE
    v_score := LEAST(1, GREATEST(0,
      0.40 * v_proximity +
      0.30 * v_gender_match +
      0.30 * v_availability
    ));
  END IF;

  IF v_category_miss THEN
    v_score := LEAST(v_score, 0.39);
  END IF;

  v_state := CASE
    WHEN v_score >= 0.66 THEN 'green'
    WHEN v_score >= 0.40 THEN 'yellow'
    ELSE 'grey'
  END;

  v_components := jsonb_build_object(
    'gender_match', v_gender_match,
    'competition_proximity', v_proximity,
    'availability', v_availability
  );
  IF v_role_position IS NOT NULL THEN
    v_components := v_components || jsonb_build_object(
      'position_match', v_position_match,
      'role_position', v_role_position,
      'candidate_position', v_cand_primary,
      'candidate_secondary_position', v_cand_secondary
    );
  END IF;

  RETURN QUERY SELECT v_score, v_state, v_components;
END;
$function$;


-- Grants: identical to live (postgres, authenticated, service_role); never anon/PUBLIC.
REVOKE ALL ON FUNCTION public.compute_club_fit(uuid, uuid, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.compute_club_fit(uuid, uuid, text, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.compute_club_fit(uuid, uuid, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_club_fit(uuid, uuid, text, text, uuid) TO service_role;

-- Stored scores were computed with the old rule.
DELETE FROM public.club_fit_cache;
