-- Rollback for 20261220130000_goal_counts_match_list.sql
-- Restores the body from 20261025150000_member_goals_and_gear_rail.sql. No data was changed.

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
  v_abroad integer := 0;
  v_home integer := 0;
  v_open integer := 0;
  v_waiting integer := 0;
BEGIN
  IF v_me IS NULL THEN RETURN '{}'::jsonb; END IF;
  SELECT p.id, p.role, p.position, p.base_country_id INTO m FROM public.profiles p WHERE p.id = v_me;
  SELECT CASE WHEN c.code LIKE 'GB%' THEN 'GB' ELSE c.code END INTO v_family FROM public.countries c WHERE c.id = m.base_country_id;

  IF m.role IN ('player', 'coach') THEN
    v_type := m.role;
    WITH roles AS (
      SELECT public.country_family_by_name(o.location_country) AS fam
        FROM public.opportunities o
        JOIN public.profiles club ON club.id = o.club_id
       WHERE o.status = 'open'
         AND o.opportunity_type::text = v_type
         AND (m.role <> 'player' OR m.position IS NULL OR o.position IS NULL OR o.position::text = m.position)
         AND (o.application_deadline IS NULL OR o.application_deadline >= current_date)
         AND NOT public.profile_is_hidden(club.is_blocked, club.frozen_minor_at)
         AND NOT public.is_blocked_pair(v_me, o.club_id)
    )
    SELECT count(*) FILTER (WHERE v_family IS NOT NULL AND fam IS NOT NULL AND fam <> v_family),
           count(*) FILTER (WHERE v_family IS NOT NULL AND fam = v_family)
      INTO v_abroad, v_home
      FROM roles;
    RETURN jsonb_build_object('roles_abroad', v_abroad, 'roles_home', v_home, 'position', m.position);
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
