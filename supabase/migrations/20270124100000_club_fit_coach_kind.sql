-- ============================================================================
-- Fit for a coaching opportunity reads the coach's own facts
-- ============================================================================
-- Found 2026-12-31 (design, confirmed by engineering on production): for an
-- applicant to a COACHING opportunity, compute_club_fit compared the facts of
-- a player. No coach has a playing category (0 of 214), so every coaching
-- application lost the category points, and the level was read with a
-- category that is not there. 40 coaching applications in 180 days.
--
-- Change, ONLY when the context is tied to an opportunity of kind coach:
--   1. Category: a match when any of coaching_categories is accepted by the
--      team, or it holds 'any'. No match or none: no points, and NO cap to
--      grey (the cap is about who can play in a team).
--   2. Specialization: the main one is a full match; one of
--      coach_other_specializations counts like a second position (0.5).
--   3. Level: the league of the coach's club for the opportunity's team.
--   4. Availability: the flag of the opportunity's kind (open_to_coach here,
--      open_to_play for a player opportunity) or the general one. A profile
--      holds one of the two today, so no score changes because of this.
-- A player opportunity, and a context with no opportunity, compute exactly
-- as before. Weights, caps and thresholds are unchanged.
--
-- INSTALLED APPS: the shape of `components` is the same. They read the
-- category row from `gender_match`, which is now right for a coach.
--
-- Rollback: supabase/rollbacks/20270124100000_club_fit_coach_kind.down.sql
-- Probe:    supabase/tests/security/club_fit_coach_kind.probe.sql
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
