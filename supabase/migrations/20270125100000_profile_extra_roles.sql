-- ============================================================================
-- Two roles in one profile, foundations (1 of 2): where the second role lives
-- ============================================================================
-- A member who plays and coaches keeps ONE profile. The account's main role
-- stays in profiles.role and never changes here. The second role lives in its
-- own table, so every rule that reads profiles keeps behaving as today,
-- installed apps included (design + Legal, 31 December 2026; the shape is in
-- the engineering note "two roles: the shape of the second role's data").
--
-- NOTHING IS VISIBLE YET. The door is closed unless app_settings says
-- otherwise, and no screen calls these functions.
--
-- 1. profile_extra_roles: the role, its positions or specialization(s) and
--    categories, its OWN club, its OWN "open" flag, and removed_at. One role on
--    per member. Closed to the app: no direct read or write.
-- 2. Reads: get_profile_extra_roles(ids) for anybody who can see the profiles
--    (only while the role is on and the profile is visible to them);
--    get_my_extra_role() for the member, also when removed.
-- 3. Writes: save_extra_role, remove_extra_role, set_extra_role_open.
--    Adding needs: main role player or coach, not blocked or frozen, birth date
--    confirmed, 18 or over, and the door open for them. Editing, removing and
--    the open flag work with the door closed.
-- 4. two_roles_door(): what the caller can add, or why not.
--    app_settings key 'two_roles_door': 'closed' (default, no row) | 'test'
--    (test accounts) | 'coaches' (coaches who add player) | 'all'.
-- 5. has_role(member, kind): main role OR second role on. Internal. For the
--    apply rule, videos, permits and every protection that depends on being a
--    coach. is_recruiter does NOT change: a second role never recruits, and no
--    rule may combine "either role is coach" with coach_recruits_for_team.
--    my_roles_include(kind) is the same for the caller, for row policies.
--
-- Removing a role: it stops being returned by the public read at once. The row
-- is kept, private, in case they add it again (Legal: no time limit, covered by
-- the policy; erased by hand on request, and with the account).
--
-- Rollback: supabase/rollbacks/20270125100000_profile_extra_roles.down.sql
-- Probe:    supabase/tests/security/profile_extra_roles.probe.sql
-- ============================================================================

CREATE TABLE public.profile_extra_roles (
  profile_id                  uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role                        text        NOT NULL,
  -- player side
  "position"                  text,
  secondary_position          text,
  playing_category            text,
  -- coach side
  coach_specialization        text,
  coach_specialization_custom text,
  coach_other_specializations text[]      NOT NULL DEFAULT '{}',
  coaching_categories         text[],
  -- the club of THIS role
  current_world_club_id       uuid        REFERENCES public.world_clubs(id) ON DELETE SET NULL,
  current_club                text,
  open                        boolean     NOT NULL DEFAULT false,
  added_at                    timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at                  timestamptz NOT NULL DEFAULT timezone('utc', now()),
  removed_at                  timestamptz,
  PRIMARY KEY (profile_id, role),
  CONSTRAINT profile_extra_roles_role_check CHECK (role IN ('player', 'coach')),
  CONSTRAINT profile_extra_roles_position_check CHECK (
    "position" IS NULL OR "position" IN ('goalkeeper', 'defender', 'midfielder', 'forward')),
  CONSTRAINT profile_extra_roles_secondary_position_check CHECK (
    secondary_position IS NULL
    OR (secondary_position IN ('goalkeeper', 'defender', 'midfielder', 'forward') AND secondary_position IS DISTINCT FROM "position")),
  CONSTRAINT profile_extra_roles_playing_category_check CHECK (
    playing_category IS NULL OR playing_category IN ('adult_women', 'adult_men', 'girls', 'boys', 'mixed')),
  CONSTRAINT profile_extra_roles_specialization_check CHECK (
    coach_specialization IS NULL OR coach_specialization IN (
      'head_coach', 'assistant_coach', 'goalkeeper_coach', 'youth_coach',
      'strength_conditioning', 'performance_analyst', 'sports_scientist', 'other')),
  CONSTRAINT profile_extra_roles_custom_check CHECK (
    (coach_specialization = 'other' AND NULLIF(btrim(coach_specialization_custom), '') IS NOT NULL)
    OR (coach_specialization IS DISTINCT FROM 'other' AND coach_specialization_custom IS NULL)),
  CONSTRAINT profile_extra_roles_other_specializations_check CHECK (
    cardinality(coach_other_specializations) <= 2
    AND coach_other_specializations <@ ARRAY[
      'head_coach', 'assistant_coach', 'goalkeeper_coach', 'youth_coach',
      'strength_conditioning', 'performance_analyst', 'sports_scientist']
    AND (cardinality(coach_other_specializations) = 0
         OR (coach_specialization IS NOT NULL AND NOT (coach_specialization = ANY (coach_other_specializations))))),
  CONSTRAINT profile_extra_roles_coaching_categories_check CHECK (
    coaching_categories IS NULL
    OR (cardinality(coaching_categories) >= 1
        AND coaching_categories <@ ARRAY['adult_women', 'adult_men', 'girls', 'boys', 'mixed', 'any']
        AND (NOT ('any' = ANY (coaching_categories)) OR cardinality(coaching_categories) = 1))),
  -- Each role holds its own side only, and what its line on a card needs.
  CONSTRAINT profile_extra_roles_side_check CHECK (
    (role = 'player'
       AND "position" IS NOT NULL AND playing_category IS NOT NULL
       AND coach_specialization IS NULL AND coaching_categories IS NULL
       AND cardinality(coach_other_specializations) = 0)
    OR (role = 'coach'
       AND coach_specialization IS NOT NULL
       AND "position" IS NULL AND secondary_position IS NULL AND playing_category IS NULL)),
  CONSTRAINT profile_extra_roles_club_name_check CHECK (current_club IS NULL OR char_length(current_club) BETWEEN 1 AND 120),
  CONSTRAINT profile_extra_roles_removed_closed_check CHECK (removed_at IS NULL OR open = false)
);

-- One role ON per member. (The key leaves room for a third kind later.)
CREATE UNIQUE INDEX profile_extra_roles_one_on ON public.profile_extra_roles (profile_id) WHERE removed_at IS NULL;
CREATE INDEX profile_extra_roles_club ON public.profile_extra_roles (current_world_club_id) WHERE removed_at IS NULL AND current_world_club_id IS NOT NULL;

COMMENT ON TABLE public.profile_extra_roles IS
  'The second role of a member (player who coaches, coach who plays). Closed to the app: read and written only through its functions.';

ALTER TABLE public.profile_extra_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profile_extra_roles FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.profile_extra_roles TO service_role;

-- ---------------------------------------------------------------------------
-- has_role: main role OR second role on. Says nothing about being visible:
-- callers apply the hidden predicate themselves. Internal only.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.has_role(p_uid uuid, p_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_uid IS NOT NULL AND p_role IN ('player', 'coach') AND (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_uid AND p.role = p_role)
    OR EXISTS (SELECT 1 FROM public.profile_extra_roles x
                WHERE x.profile_id = p_uid AND x.role = p_role AND x.removed_at IS NULL)
  )
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, text) TO service_role;

-- The same for the caller, for row policies and the app.
CREATE FUNCTION public.my_roles_include(p_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role((SELECT auth.uid()), p_role)
$$;
REVOKE ALL ON FUNCTION public.my_roles_include(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_roles_include(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- The door: what the caller can add, or why not.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.two_roles_door()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  p      record;
  v_door text;
  v_add  text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'unavailable');
  END IF;
  SELECT role, is_blocked, frozen_minor_at, date_of_birth, dob_required_since, is_test_account, onboarding_completed
    INTO p FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR p.onboarding_completed IS NOT TRUE OR p.role NOT IN ('player', 'coach') THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'main_role');
  END IF;
  v_add := CASE p.role WHEN 'player' THEN 'coach' ELSE 'player' END;
  IF public.profile_is_hidden(p.is_blocked, p.frozen_minor_at) THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'unavailable');
  END IF;
  IF EXISTS (SELECT 1 FROM public.profile_extra_roles x WHERE x.profile_id = v_uid AND x.removed_at IS NULL) THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'has_role');
  END IF;
  SELECT COALESCE((SELECT value FROM public.app_settings WHERE key = 'two_roles_door'), 'closed') INTO v_door;
  IF NOT (v_door = 'all'
          OR (v_door = 'coaches' AND (p.role = 'coach' OR p.is_test_account IS TRUE))
          OR (v_door = 'test' AND p.is_test_account IS TRUE)) THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'door_closed');
  END IF;
  -- The role they could add is named from here on, so the screen can send
  -- them to the birth-date step and bring them back to the form.
  IF p.date_of_birth IS NULL THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'birth_date', 'role', v_add);
  END IF;
  IF NOT public.profile_is_adult(p.date_of_birth) THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'under_18');
  END IF;
  IF public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since) THEN
    RETURN jsonb_build_object('can_add', NULL, 'reason', 'unavailable');
  END IF;
  RETURN jsonb_build_object('can_add', v_add, 'reason', NULL, 'role', v_add);
END;
$$;
REVOKE ALL ON FUNCTION public.two_roles_door() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.two_roles_door() TO authenticated;

-- ---------------------------------------------------------------------------
-- Public read: a page of people in one call. Only roles that are ON, only
-- profiles the caller may see (hidden predicate, and blocks between the two).
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.get_profile_extra_roles(p_ids uuid[])
RETURNS TABLE (
  profile_id uuid, role text,
  "position" text, secondary_position text, playing_category text,
  coach_specialization text, coach_specialization_custom text,
  coach_other_specializations text[], coaching_categories text[],
  club_id uuid, club_name text, club_crest text, open boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT x.profile_id, x.role,
         x."position", x.secondary_position, x.playing_category,
         x.coach_specialization, x.coach_specialization_custom,
         x.coach_other_specializations, x.coaching_categories,
         wc.id, COALESCE(wc.club_name, x.current_club), wc.avatar_url, x.open
    FROM public.profile_extra_roles x
    JOIN public.profiles p ON p.id = x.profile_id
    LEFT JOIN public.world_clubs wc ON wc.id = x.current_world_club_id
   WHERE x.profile_id = ANY (p_ids[1:200])
     AND x.removed_at IS NULL
     AND p.onboarding_completed = true
     AND p.role IN ('player', 'coach')
     AND NOT public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since)
     AND ((SELECT auth.uid()) IS NULL OR NOT public.is_blocked_pair((SELECT auth.uid()), x.profile_id))
$$;
REVOKE ALL ON FUNCTION public.get_profile_extra_roles(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_profile_extra_roles(uuid[]) TO anon, authenticated;

-- The member's own, also when removed (to fill the form again).
CREATE FUNCTION public.get_my_extra_role()
RETURNS TABLE (
  role text, is_on boolean,
  "position" text, secondary_position text, playing_category text,
  coach_specialization text, coach_specialization_custom text,
  coach_other_specializations text[], coaching_categories text[],
  club_id uuid, club_name text, club_crest text, open boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT x.role, x.removed_at IS NULL,
         x."position", x.secondary_position, x.playing_category,
         x.coach_specialization, x.coach_specialization_custom,
         x.coach_other_specializations, x.coaching_categories,
         wc.id, COALESCE(wc.club_name, x.current_club), wc.avatar_url, x.open
    FROM public.profile_extra_roles x
    LEFT JOIN public.world_clubs wc ON wc.id = x.current_world_club_id
   WHERE x.profile_id = (SELECT auth.uid())
   ORDER BY (x.removed_at IS NULL) DESC, x.updated_at DESC
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.get_my_extra_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_extra_role() TO authenticated;

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.save_extra_role(
  p_role                        text,
  p_position                    text    DEFAULT NULL,
  p_secondary_position          text    DEFAULT NULL,
  p_playing_category            text    DEFAULT NULL,
  p_coach_specialization        text    DEFAULT NULL,
  p_coach_specialization_custom text    DEFAULT NULL,
  p_coach_other_specializations text[]  DEFAULT NULL,
  p_coaching_categories         text[]  DEFAULT NULL,
  p_world_club_id               uuid    DEFAULT NULL,
  p_club_name                   text    DEFAULT NULL,
  p_open                        boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_on     record;
  v_door   jsonb;
  v_custom text := NULLIF(btrim(left(COALESCE(p_coach_specialization_custom, ''), 80)), '');
  v_club   text := NULLIF(btrim(left(COALESCE(p_club_name, ''), 120)), '');
  v_others text[];
  v_cats   text[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('player', 'coach') THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid');
  END IF;
  -- A blocked or frozen account writes nothing.
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)) THEN
    RETURN jsonb_build_object('success', false, 'error', 'unavailable');
  END IF;

  SELECT * INTO v_on FROM public.profile_extra_roles WHERE profile_id = v_uid AND removed_at IS NULL;
  IF FOUND AND v_on.role <> p_role THEN
    RETURN jsonb_build_object('success', false, 'error', 'has_role');
  END IF;
  IF NOT FOUND THEN
    -- Adding (or adding again): the door decides, and says why not.
    v_door := public.two_roles_door();
    IF v_door->>'can_add' IS DISTINCT FROM p_role THEN
      RETURN jsonb_build_object('success', false, 'error', COALESCE(v_door->>'reason', 'main_role'));
    END IF;
  END IF;

  IF p_role = 'coach' THEN
    IF p_coach_specialization IS DISTINCT FROM 'other' THEN v_custom := NULL; END IF;
    -- The others: no repeats, never the main one, two at most.
    SELECT COALESCE(array_agg(s ORDER BY ord), '{}') INTO v_others FROM (
      SELECT s, min(ord) AS ord FROM unnest(COALESCE(p_coach_other_specializations, '{}'::text[])) WITH ORDINALITY AS u(s, ord)
       WHERE s IS DISTINCT FROM p_coach_specialization GROUP BY s ORDER BY min(ord) LIMIT 2) t;
    v_cats := CASE WHEN p_coaching_categories IS NULL OR cardinality(p_coaching_categories) = 0 THEN NULL
                   WHEN 'any' = ANY (p_coaching_categories) THEN ARRAY['any']
                   ELSE (SELECT array_agg(DISTINCT c) FROM unnest(p_coaching_categories) AS c) END;
  ELSE
    v_custom := NULL; v_others := '{}'; v_cats := NULL;
  END IF;

  BEGIN
    INSERT INTO public.profile_extra_roles AS x (
      profile_id, role, "position", secondary_position, playing_category,
      coach_specialization, coach_specialization_custom, coach_other_specializations, coaching_categories,
      current_world_club_id, current_club, open, removed_at)
    VALUES (
      v_uid, p_role,
      CASE WHEN p_role = 'player' THEN p_position END,
      CASE WHEN p_role = 'player' THEN NULLIF(p_secondary_position, p_position) END,
      CASE WHEN p_role = 'player' THEN p_playing_category END,
      CASE WHEN p_role = 'coach' THEN p_coach_specialization END,
      v_custom, v_others, v_cats,
      p_world_club_id, CASE WHEN p_world_club_id IS NULL THEN v_club END,
      COALESCE(p_open, false), NULL)
    ON CONFLICT (profile_id, role) DO UPDATE SET
      "position" = EXCLUDED."position",
      secondary_position = EXCLUDED.secondary_position,
      playing_category = EXCLUDED.playing_category,
      coach_specialization = EXCLUDED.coach_specialization,
      coach_specialization_custom = EXCLUDED.coach_specialization_custom,
      coach_other_specializations = EXCLUDED.coach_other_specializations,
      coaching_categories = EXCLUDED.coaching_categories,
      current_world_club_id = EXCLUDED.current_world_club_id,
      current_club = EXCLUDED.current_club,
      -- Not sent: an edit keeps the flag, a role added again starts closed.
      open = CASE WHEN p_open IS NOT NULL THEN p_open WHEN x.removed_at IS NULL THEN x.open ELSE false END,
      added_at = CASE WHEN x.removed_at IS NULL THEN x.added_at ELSE timezone('utc', now()) END,
      removed_at = NULL,
      updated_at = timezone('utc', now());
  EXCEPTION
    WHEN check_violation OR not_null_violation OR foreign_key_violation THEN
      RETURN jsonb_build_object('success', false, 'error', 'invalid');
  END;

  RETURN jsonb_build_object('success', true, 'role', p_role);
END;
$$;
REVOKE ALL ON FUNCTION public.save_extra_role(text, text, text, text, text, text, text[], text[], uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_extra_role(text, text, text, text, text, text, text[], text[], uuid, text, boolean) TO authenticated;

CREATE FUNCTION public.remove_extra_role()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  n     int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;
  UPDATE public.profile_extra_roles
     SET removed_at = timezone('utc', now()), open = false, updated_at = timezone('utc', now())
   WHERE profile_id = v_uid AND removed_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('success', true, 'removed', n = 1);
END;
$$;
REVOKE ALL ON FUNCTION public.remove_extra_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_extra_role() TO authenticated;

-- "Open to play" / "Open to coach" of the second role. Independent from the
-- main role's flag, and it writes no feed item.
CREATE FUNCTION public.set_extra_role_open(p_open boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  n     int;
BEGIN
  IF v_uid IS NULL OR p_open IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid');
  END IF;
  -- Turning it ON needs an account that others can see. Turning it off always works.
  IF p_open AND EXISTS (
       SELECT 1 FROM public.profiles p WHERE p.id = v_uid
          AND (public.profile_is_uncontactable(p.is_blocked, p.frozen_minor_at, p.role, p.date_of_birth, p.dob_required_since)
               OR NOT public.profile_is_adult(p.date_of_birth))) THEN
    RETURN jsonb_build_object('success', false, 'error', 'unavailable');
  END IF;
  UPDATE public.profile_extra_roles
     SET open = p_open, updated_at = timezone('utc', now())
   WHERE profile_id = v_uid AND removed_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_role');
  END IF;
  RETURN jsonb_build_object('success', true, 'open', p_open);
END;
$$;
REVOKE ALL ON FUNCTION public.set_extra_role_open(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_extra_role_open(boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- Self-check: the table is closed and the internal helper is internal.
-- ---------------------------------------------------------------------------
DO $check$
BEGIN
  IF has_table_privilege('authenticated', 'public.profile_extra_roles', 'SELECT')
     OR has_table_privilege('anon', 'public.profile_extra_roles', 'SELECT')
     OR has_table_privilege('authenticated', 'public.profile_extra_roles', 'INSERT')
     OR has_table_privilege('authenticated', 'public.profile_extra_roles', 'UPDATE') THEN
    RAISE EXCEPTION 'profile_extra_roles is open to the app';
  END IF;
  IF has_function_privilege('authenticated', 'public.has_role(uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.has_role(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'has_role is callable by the app';
  END IF;
  IF has_function_privilege('anon', 'public.save_extra_role(text, text, text, text, text, text, text[], text[], uuid, text, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.two_roles_door()', 'EXECUTE') THEN
    RAISE EXCEPTION 'a write path is callable signed out';
  END IF;
END
$check$;
