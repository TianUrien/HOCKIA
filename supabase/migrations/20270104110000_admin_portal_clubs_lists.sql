-- New admin portal, "Clubes": reviewing claims, the club accounts outside the
-- directory, and leagues. Needs 20270104100000.
-- Every change is written in "Cambios" by the triggers of 20270103100000.
-- Rollback: supabase/rollbacks/20270104110000_admin_portal_clubs_lists.down.sql
-- Probe: supabase/tests/security/admin_portal_clubs_lists.probe.sql

-- ── Claims ──────────────────────────────────────────────────────────────────
CREATE FUNCTION public.admin_list_open_claims()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'club_id', w.id, 'club', w.club_name, 'country', c.code, 'crest', w.avatar_url,
             'account_id', p.id, 'account', p.full_name, 'at', o.created_at, 'pending', w.claimed_profile_id IS DISTINCT FROM p.id,
             'hidden', public.profile_is_hidden(p.is_blocked, p.frozen_minor_at),
             'match', CASE WHEN o.different THEN 'different'
                           WHEN regexp_replace(lower(p.full_name), '[^[:alnum:]]', '', 'g') = regexp_replace(lower(w.club_name), '[^[:alnum:]]', '', 'g') THEN 'same'
                           ELSE 'similar' END)
             ORDER BY o.created_at, w.club_name), '[]')
            FROM admin_world_open_claims() o JOIN world_clubs w ON w.id = o.club_id JOIN countries c ON c.id = w.country_id JOIN profiles p ON p.id = o.profile_id);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_open_claims() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_open_claims() TO authenticated;

-- Marks claims as looked at. Only those that are open and already have the club:
-- a request that waits for it is answered by giving it (admin_set_club_owner).
CREATE FUNCTION public.admin_review_claims(p_ids uuid[])
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n int;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  UPDATE world_club_claims SET reviewed_at = now(), reviewed_by = (SELECT id FROM profiles WHERE id = auth.uid())
   WHERE id IN (SELECT o.id FROM admin_world_open_claims() o JOIN world_clubs w ON w.id = o.club_id WHERE o.id = ANY (p_ids) AND w.claimed_profile_id = o.profile_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_review_claims(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_claims(uuid[]) TO authenticated;

-- Takes the club from the account that claimed it. Nothing when it is no longer so.
CREATE FUNCTION public.admin_revoke_claim(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c world_club_claims;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  SELECT * INTO c FROM world_club_claims WHERE id = p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('done', false, 'block', 'changed_later'); END IF;
  PERFORM 1 FROM world_clubs WHERE id = c.world_club_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM admin_world_open_claims() o WHERE o.id = p_id) THEN RETURN jsonb_build_object('done', false, 'block', 'changed_later'); END IF;
  IF EXISTS (SELECT 1 FROM world_clubs WHERE id = c.world_club_id AND claimed_profile_id = c.profile_id) THEN
    RETURN public.admin_set_club_owner(c.world_club_id, NULL);
  END IF;
  -- It was still waiting: the request ends and the account's own link goes.
  UPDATE world_club_claims SET status = 'revoked', reviewed_at = now(), reviewed_by = (SELECT id FROM profiles WHERE id = auth.uid()) WHERE id = p_id;
  UPDATE profiles SET current_world_club_id = NULL WHERE id = c.profile_id AND current_world_club_id = c.world_club_id;
  RETURN jsonb_build_object('done', true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_revoke_claim(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_claim(uuid) TO authenticated;

-- ── Club accounts outside the directory ─────────────────────────────────────
-- Each account with the club of the directory it looks most like, in its place.
-- 'taken': the same name, run by another account. 'free': the same name, nobody
-- runs it. 'similar': almost. 'none': it is not there.
CREATE FUNCTION public.admin_world_outside_matches()
RETURNS TABLE (id uuid, published boolean, country_id int, kind text, club_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT a.id, a.published, a.country_id,
         CASE WHEN m.id IS NULL THEN 'none' WHEN NOT m.same THEN 'similar' WHEN m.owned THEN 'taken' ELSE 'free' END, m.id
    FROM (SELECT o.id, o.published, coalesce(p.base_country_id, p.nationality_country_id) AS country_id, world_club_key(p.full_name) AS key
            FROM admin_world_outside_accounts() o JOIN profiles p ON p.id = o.id) a
    LEFT JOIN countries ac ON ac.id = a.country_id
    LEFT JOIN LATERAL (
      SELECT x.id, x.same, x.owned
        FROM (SELECT w.id, w.club_name, w.claimed_profile_id IS NOT NULL AS owned, world_club_key(w.club_name) = a.key AND a.key <> '' AS same,
                     similarity(world_club_key(w.club_name), a.key) AS s
                FROM world_clubs w JOIN countries c ON c.id = w.country_id
               WHERE a.country_id IS NULL OR world_country_group(c.code) = world_country_group(ac.code)) x
       WHERE x.same OR x.s >= 0.5
       ORDER BY x.same DESC, x.owned DESC, x.s DESC, x.club_name LIMIT 1) m ON true;
$$;
REVOKE ALL ON FUNCTION public.admin_world_outside_matches() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.admin_list_outside_accounts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'photo', p.avatar_url, 'country', c.code, 'since', p.created_at, 'published', m.published, 'kind', m.kind,
             'club', CASE WHEN w.id IS NOT NULL THEN jsonb_build_object('id', w.id, 'name', w.club_name, 'country', wc.code, 'crest', w.avatar_url,
                       'owner', CASE WHEN q.id IS NOT NULL THEN jsonb_build_object('id', q.id, 'name', q.full_name, 'photo', q.avatar_url, 'since', q.created_at, 'hidden', public.profile_is_hidden(q.is_blocked, q.frozen_minor_at),
                         'published', EXISTS (SELECT 1 FROM opportunities o WHERE o.club_id = q.id AND o.published_at IS NOT NULL AND o.status IN ('open', 'closed') AND o.taken_down_at IS NULL)) END) END)
             ORDER BY m.published DESC, p.full_name), '[]')
            FROM admin_world_outside_matches() m JOIN profiles p ON p.id = m.id
            LEFT JOIN countries c ON c.id = m.country_id
            LEFT JOIN world_clubs w ON w.id = m.club_id LEFT JOIN countries wc ON wc.id = w.country_id LEFT JOIN profiles q ON q.id = w.claimed_profile_id);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_outside_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_outside_accounts() TO authenticated;

-- Adds the club of an account with the name, country and photo of its profile,
-- and gives it to the account. With a similar one in the list it stops, unless
-- the admin said they are two (`p_apart`).
CREATE FUNCTION public.admin_add_club_for_account(p_profile_id uuid, p_apart boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record; p profiles; v_id uuid; v_region int; v jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('world_club_claim:' || p_profile_id::text));
  SELECT * INTO m FROM admin_world_outside_matches() WHERE id = p_profile_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('done', false, 'block', 'changed_later'); END IF;
  IF m.country_id IS NULL THEN RETURN jsonb_build_object('done', false, 'block', 'no_country'); END IF;
  IF m.kind IN ('taken', 'free') OR (m.kind = 'similar' AND NOT coalesce(p_apart, false)) THEN RETURN jsonb_build_object('done', false, 'block', 'similar'); END IF;
  SELECT * INTO p FROM profiles WHERE id = p_profile_id;
  -- The leagues and region the account already chose, if they are of that country.
  v_region := (SELECT id FROM world_provinces WHERE id = p.world_region_id AND country_id = m.country_id);
  BEGIN
    INSERT INTO world_clubs (club_id, club_name, club_name_normalized, country_id, province_id, women_league_id, men_league_id, avatar_url, created_from, created_by)
    VALUES (gen_random_uuid()::text, btrim(p.full_name), lower(btrim(p.full_name)), m.country_id, v_region,
            (SELECT l.id FROM world_leagues l WHERE l.id = p.womens_league_id AND l.province_id IS NOT DISTINCT FROM v_region AND (v_region IS NOT NULL OR l.country_id = m.country_id)),
            (SELECT l.id FROM world_leagues l WHERE l.id = p.mens_league_id AND l.province_id IS NOT DISTINCT FROM v_region AND (v_region IS NOT NULL OR l.country_id = m.country_id)),
            p.avatar_url, 'admin', (SELECT id FROM profiles WHERE id = auth.uid()))
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('done', false, 'block', 'similar'); END;
  v := public.admin_set_club_owner(v_id, p_profile_id);
  IF NOT (v->>'done')::boolean THEN RAISE EXCEPTION 'The club could not be given: %', v; END IF;
  RETURN jsonb_build_object('done', true, 'club', v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_add_club_for_account(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_club_for_account(uuid, boolean) TO authenticated;

-- ── Leagues and regions ─────────────────────────────────────────────────────
-- A league that is renamed: the copies in profiles that said the old name.
CREATE FUNCTION public.spread_world_league_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE profiles SET mens_league_division = NEW.name WHERE mens_league_id = NEW.id AND mens_league_division = OLD.name;
  UPDATE profiles SET womens_league_division = NEW.name WHERE womens_league_id = NEW.id AND womens_league_division = OLD.name;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.spread_world_league_name() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER world_leagues_spread_name AFTER UPDATE OF name ON public.world_leagues
  FOR EACH ROW WHEN (NEW.name IS DISTINCT FROM OLD.name) EXECUTE FUNCTION public.spread_world_league_name();

-- `others`: what else keeps a league or region from being deleted.
CREATE FUNCTION public.admin_get_leagues()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  RETURN jsonb_build_object(
    'clubs', (SELECT count(*) FROM world_clubs),
    'countries', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'without', coalesce(k.n, 0), 'leagues', coalesce(l.n, 0), 'used', coalesce(k.used, 0))), '[]')
                    FROM countries c
                    LEFT JOIN (SELECT country_id, count(*) FILTER (WHERE women_league_id IS NULL AND men_league_id IS NULL) AS n,
                                      count(*) FILTER (WHERE women_league_id IS NOT NULL OR men_league_id IS NOT NULL) AS used FROM world_clubs GROUP BY 1) k ON k.country_id = c.id
                    LEFT JOIN (SELECT coalesce(x.country_id, r.country_id) AS country_id, count(*) AS n FROM world_leagues x LEFT JOIN world_provinces r ON r.id = x.province_id GROUP BY 1) l ON l.country_id = c.id
                   WHERE k.country_id IS NOT NULL OR l.country_id IS NOT NULL),
    'leagues', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'tier', l.tier, 'country_id', c.id, 'country', c.code, 'region_id', r.id, 'region', r.name,
                         'women', (SELECT count(*) FROM world_clubs w WHERE w.women_league_id = l.id), 'men', (SELECT count(*) FROM world_clubs w WHERE w.men_league_id = l.id),
                         'clubs', (SELECT count(*) FROM world_clubs w WHERE l.id IN (w.women_league_id, w.men_league_id)),
                         'others', (SELECT count(*) FROM profiles p WHERE l.id IN (p.mens_league_id, p.womens_league_id)) + (SELECT count(*) FROM recruiting_context x WHERE x.competition_id = l.id),
                         'under', (SELECT count(*) FROM world_leagues x WHERE x.parent_pyramid_id = l.id))), '[]')
                  FROM world_leagues l LEFT JOIN world_provinces r ON r.id = l.province_id JOIN countries c ON c.id = coalesce(r.country_id, l.country_id)),
    'regions', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'country_id', c.id, 'country', c.code,
                         'leagues', (SELECT count(*) FROM world_leagues l WHERE l.province_id = r.id), 'clubs', (SELECT count(*) FROM world_clubs w WHERE w.province_id = r.id),
                         'others', (SELECT count(*) FROM profiles p WHERE p.world_region_id = r.id))), '[]')
                  FROM world_provinces r JOIN countries c ON c.id = r.country_id));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_leagues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_leagues() TO authenticated;

-- The clubs of a country that miss a league, women's or men's.
CREATE FUNCTION public.admin_clubs_to_assign(p_country_id int)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.club_name, 'crest', w.avatar_url, 'region_id', w.province_id, 'women', w.women_league_id IS NOT NULL, 'men', w.men_league_id IS NOT NULL)
             ORDER BY w.club_name), '[]')
            FROM world_clubs w WHERE w.country_id = p_country_id AND (w.women_league_id IS NULL OR w.men_league_id IS NULL));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_clubs_to_assign(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_clubs_to_assign(int) TO authenticated;

-- One league for several clubs at once. It fills what is empty and never
-- replaces a league. A club without a region takes the one of the league.
CREATE FUNCTION public.admin_assign_league(p_league_id int, p_women boolean, p_men boolean, p_club_ids uuid[])
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v record; c record; v_n int := 0;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  SELECT l.province_id, coalesce(r.country_id, l.country_id) AS country_id INTO v FROM world_leagues l LEFT JOIN world_provinces r ON r.id = l.province_id WHERE l.id = p_league_id;
  IF NOT FOUND OR NOT (coalesce(p_women, false) OR coalesce(p_men, false)) THEN RETURN 0; END IF;
  FOR c IN SELECT id FROM world_clubs
            WHERE id = ANY (p_club_ids) AND country_id = v.country_id AND (province_id IS NULL OR province_id = v.province_id)
              AND (NOT coalesce(p_women, false) OR women_league_id IS NULL) AND (NOT coalesce(p_men, false) OR men_league_id IS NULL)
            ORDER BY id FOR UPDATE LOOP
    BEGIN
      UPDATE world_clubs SET province_id = v.province_id, women_league_id = CASE WHEN p_women THEN p_league_id ELSE women_league_id END,
             men_league_id = CASE WHEN p_men THEN p_league_id ELSE men_league_id END WHERE id = c.id;
      v_n := v_n + 1;
    -- That region already has a club with the same name: it stays as it was.
    EXCEPTION WHEN unique_violation THEN NULL; END;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_assign_league(int, boolean, boolean, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_league(int, boolean, boolean, uuid[]) TO authenticated;

-- Everything in a league goes to another one of the same place, so that the
-- first can be deleted.
CREATE FUNCTION public.admin_move_league(p_from int, p_to int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n int;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  IF p_from = p_to OR (SELECT count(*) FROM world_leagues a JOIN world_leagues b ON b.id = p_to
                        WHERE a.id = p_from AND a.province_id IS NOT DISTINCT FROM b.province_id AND (a.province_id IS NOT NULL OR a.country_id = b.country_id)) <> 1 THEN
    RETURN jsonb_build_object('done', false);
  END IF;
  UPDATE world_clubs SET women_league_id = CASE WHEN women_league_id = p_from THEN p_to ELSE women_league_id END,
         men_league_id = CASE WHEN men_league_id = p_from THEN p_to ELSE men_league_id END
   WHERE p_from IN (women_league_id, men_league_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  -- The accounts that run those clubs already moved with them.
  UPDATE profiles SET mens_league_id = CASE WHEN mens_league_id = p_from THEN p_to ELSE mens_league_id END,
         womens_league_id = CASE WHEN womens_league_id = p_from THEN p_to ELSE womens_league_id END
   WHERE p_from IN (mens_league_id, womens_league_id);
  UPDATE recruiting_context SET competition_id = p_to WHERE competition_id = p_from;
  RETURN jsonb_build_object('done', true, 'clubs', v_n);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_move_league(int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_move_league(int, int) TO authenticated;
