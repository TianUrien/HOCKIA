-- Goal card: the count is the list it opens.
--
-- get_my_goal_actions counts open opportunities abroad and in the member's
-- country for the goal card ("4 open opportunities abroad for midfielders").
-- "See" opened the general list, which could not show that set: found in the
-- iPhone check of release 1.3.30 (fault 22). Two changes, decided with the UX
-- lead and approved by the founder for this release:
--
-- 1. The count only holds opportunities the member can apply to, by the two
--    rules of check_application_eligibility (20260928240000):
--    - EU passport: an opportunity that requires one is left out when the
--      member has a nationality on file and neither is EU
--      (public.eu_country_ids()). No nationality on file: counted. This rule
--      has no limit by type, so it holds for players and coaches.
--    - Team side, players only: men's side sees Men, Boys, Mixed; women's side
--      sees Women, Girls, Mixed; no team on the profile or on the opportunity:
--      counted. Coaches are not limited by team.
--    The member's own opportunities are left out. Counts can go DOWN.
-- 2. The ids behind each count come back too (abroad_ids, home_ids, newest
--    first), so the list can open on exactly those.
--
-- Old clients read roles_abroad, roles_home and position only and ignore the
-- new keys. Signature and grants are unchanged. Hidden publishers and blocked
-- pairs stay out, as before. No data is changed.
--
-- Body copied from 20261025150000_member_goals_and_gear_rail.sql.
-- Rollback: supabase/rollbacks/20261220130000_goal_counts_match_list.down.sql

CREATE OR REPLACE FUNCTION public.get_my_goal_actions()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := (SELECT auth.uid());
  m record;
  v_family text;
  v_type text;
  v_side text;
  v_eu_ids int[] := public.eu_country_ids();
  v_no_eu boolean := false;
  v_abroad_ids uuid[] := '{}';
  v_home_ids uuid[] := '{}';
  v_abroad integer := 0;
  v_home integer := 0;
  v_open integer := 0;
  v_waiting integer := 0;
BEGIN
  IF v_me IS NULL THEN RETURN '{}'::jsonb; END IF;
  SELECT p.id, p.role, p.position, p.base_country_id, p.gender, p.nationality_country_id, p.nationality2_country_id INTO m FROM public.profiles p WHERE p.id = v_me;
  SELECT CASE WHEN c.code LIKE 'GB%' THEN 'GB' ELSE c.code END INTO v_family FROM public.countries c WHERE c.id = m.base_country_id;

  IF m.role IN ('player', 'coach') THEN
    v_type := m.role;
    -- The team side a player can apply to, as check_application_eligibility
    -- and client/src/lib/opportunityEligibility.ts read it. Unknown: no limit.
    v_side := CASE
      WHEN m.role <> 'player' THEN NULL
      WHEN lower(btrim(coalesce(m.gender, ''))) IN ('men', 'man', 'male') THEN 'men'
      WHEN lower(btrim(coalesce(m.gender, ''))) IN ('women', 'woman', 'female') THEN 'women'
      ELSE NULL
    END;
    -- Has a nationality on file and neither is EU: opportunities that require
    -- an EU passport are not theirs to apply to. None on file: no limit.
    v_no_eu := (m.nationality_country_id IS NOT NULL OR m.nationality2_country_id IS NOT NULL)
      AND NOT (coalesce(m.nationality_country_id = ANY (v_eu_ids), false)
               OR coalesce(m.nationality2_country_id = ANY (v_eu_ids), false));
    WITH roles AS (
      SELECT o.id, o.created_at, public.country_family_by_name(o.location_country) AS fam
        FROM public.opportunities o
        JOIN public.profiles club ON club.id = o.club_id
       WHERE o.status = 'open'
         AND o.opportunity_type::text = v_type
         AND (m.role <> 'player' OR m.position IS NULL OR o.position IS NULL OR o.position::text = m.position)
         AND (o.application_deadline IS NULL OR o.application_deadline >= current_date)
         AND NOT public.profile_is_hidden(club.is_blocked, club.frozen_minor_at)
         AND NOT public.is_blocked_pair(v_me, o.club_id)
         AND o.club_id <> v_me
         AND NOT (v_no_eu AND coalesce(o.eu_passport_required, false))
         AND (v_side IS NULL OR o.gender IS NULL
              OR (v_side = 'men' AND o.gender::text IN ('Men', 'Boys', 'Mixed'))
              OR (v_side = 'women' AND o.gender::text IN ('Women', 'Girls', 'Mixed')))
    )
    SELECT count(*) FILTER (WHERE v_family IS NOT NULL AND fam IS NOT NULL AND fam <> v_family),
           count(*) FILTER (WHERE v_family IS NOT NULL AND fam = v_family),
           coalesce(array_agg(id ORDER BY created_at DESC, id) FILTER (WHERE v_family IS NOT NULL AND fam IS NOT NULL AND fam <> v_family), '{}'),
           coalesce(array_agg(id ORDER BY created_at DESC, id) FILTER (WHERE v_family IS NOT NULL AND fam = v_family), '{}')
      INTO v_abroad, v_home, v_abroad_ids, v_home_ids
      FROM roles;
    RETURN jsonb_build_object('roles_abroad', v_abroad, 'roles_home', v_home, 'position', m.position,
                              'abroad_ids', to_jsonb(v_abroad_ids), 'home_ids', to_jsonb(v_home_ids));
  ELSIF m.role = 'club' THEN
    SELECT count(*) INTO v_open FROM public.opportunities o WHERE o.club_id = v_me AND o.status = 'open';
    SELECT count(*) INTO v_waiting
      FROM public.opportunity_applications a
      JOIN public.opportunities o ON o.id = a.opportunity_id
      JOIN public.profiles ap ON ap.id = a.applicant_id
     WHERE o.club_id = v_me AND o.status = 'open' AND a.status = 'pending'
       AND NOT public.profile_is_hidden(ap.is_blocked, ap.frozen_minor_at);
    RETURN jsonb_build_object('open_roles', v_open, 'applicants_waiting', v_waiting);
  END IF;
  RETURN '{}'::jsonb;
END;
$$;
