-- New admin portal, "Clubes": the main page, the panel to correct or add a
-- club, and giving a club to an account or taking it back in one step.
-- Rules of what a change reaches are in 20270103100000.
-- Members = players and coaches of admin_base_members(): sign-up finished, no
-- test, blocked, frozen or under-18 accounts, in lists and in counts.
-- Rollback: supabase/rollbacks/20270104100000_admin_portal_clubs.down.sql
-- Probe: supabase/tests/security/admin_portal_clubs.probe.sql

-- A name without the words every club shares: "Club Uno HC" and "Uno Hockey".
CREATE FUNCTION public.world_club_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  SELECT regexp_replace(regexp_replace(translate(lower(coalesce(p_name, '')), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'),
                                       '\m(hockey|club|hc|fc|de|the)\M', '', 'g'), '[^[:alnum:]]', '', 'g');
$$;
REVOKE ALL ON FUNCTION public.world_club_key(text) FROM PUBLIC, anon, authenticated;

-- The United Kingdom and its nations are one place when names are compared.
CREATE FUNCTION public.world_country_group(p_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$ SELECT CASE WHEN p_code LIKE 'GB%' THEN 'GB' ELSE p_code END $$;
REVOKE ALL ON FUNCTION public.world_country_group(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.admin_world_club_members()
RETURNS TABLE (club_id uuid, n bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.current_world_club_id, count(*)
    FROM admin_base_members() m JOIN profiles p ON p.id = m.id
   WHERE m.role IN ('player', 'coach') AND p.current_world_club_id IS NOT NULL
   GROUP BY 1;
$$;
REVOKE ALL ON FUNCTION public.admin_world_club_members() FROM PUBLIC, anon, authenticated;

-- Pairs that look like the same club, also across the UK nations.
CREATE FUNCTION public.admin_world_club_pairs()
RETURNS TABLE (a_id uuid, b_id uuid, same_key boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH k AS MATERIALIZED (
    SELECT w.id, world_country_group(c.code) AS place, world_club_key(w.club_name) AS key
      FROM world_clubs w JOIN countries c ON c.id = w.country_id
  )
  -- Without the shared words: "UWA Hockey Club" and "Hume Hockey Club" are two.
  SELECT a.id, b.id, a.key = b.key AND a.key <> ''
    FROM k a JOIN k b ON b.place = a.place AND a.id < b.id
   WHERE (a.key = b.key AND a.key <> '') OR similarity(a.key, b.key) >= 0.6;
$$;
REVOKE ALL ON FUNCTION public.admin_world_club_pairs() FROM PUBLIC, anon, authenticated;

-- Claims nobody has looked at, while that account still runs the club (or is
-- waiting for it). `different`: the account has clearly another name.
CREATE FUNCTION public.admin_world_open_claims()
RETURNS TABLE (id uuid, club_id uuid, profile_id uuid, created_at timestamptz, different boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT c.id, c.world_club_id, c.profile_id, c.created_at,
         similarity(world_club_key(p.full_name), world_club_key(w.club_name)) < 0.4
           AND NOT coalesce(strpos(world_club_key(p.full_name), nullif(world_club_key(w.club_name), '')) > 0, false)
           AND NOT coalesce(strpos(world_club_key(w.club_name), nullif(world_club_key(p.full_name), '')) > 0, false)
    FROM world_club_claims c
    JOIN world_clubs w ON w.id = c.world_club_id
    JOIN profiles p ON p.id = c.profile_id
   WHERE c.reviewed_at IS NULL
     AND (c.status = 'pending' OR (c.status IN ('auto_approved', 'approved') AND w.claimed_profile_id = c.profile_id));
$$;
REVOKE ALL ON FUNCTION public.admin_world_open_claims() FROM PUBLIC, anon, authenticated;

-- Club accounts without a club in the directory.
CREATE FUNCTION public.admin_world_outside_accounts()
RETURNS TABLE (id uuid, published boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, EXISTS (SELECT 1 FROM opportunities o WHERE o.club_id = m.id AND o.published_at IS NOT NULL AND o.status IN ('open', 'closed') AND o.taken_down_at IS NULL)
    FROM admin_base_members() m
   WHERE m.role = 'club' AND NOT EXISTS (SELECT 1 FROM world_clubs w WHERE w.claimed_profile_id = m.id);
$$;
REVOKE ALL ON FUNCTION public.admin_world_outside_accounts() FROM PUBLIC, anon, authenticated;

-- Clubs with members and nobody running them. Not when the same club is in the
-- list a second time and that one is run by an account: it needs a merge.
CREATE FUNCTION public.admin_world_clubs_to_invite()
RETURNS TABLE (id uuid, n bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT w.id, m.n
    FROM world_clubs w
    JOIN admin_world_club_members() m ON m.club_id = w.id
    JOIN countries c ON c.id = w.country_id
   WHERE m.n >= 3 AND w.claimed_profile_id IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM world_clubs o JOIN countries oc ON oc.id = o.country_id
        WHERE o.claimed_profile_id IS NOT NULL AND world_country_group(oc.code) = world_country_group(c.code)
          AND world_club_key(o.club_name) = world_club_key(w.club_name));
$$;
REVOKE ALL ON FUNCTION public.admin_world_clubs_to_invite() FROM PUBLIC, anon, authenticated;

-- One club as the page shows it.
CREATE FUNCTION public.admin_world_club_row(p_id uuid, p_members bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object('id', w.id, 'name', w.club_name, 'country', c.code, 'crest', w.avatar_url,
           'members', coalesce(p_members, 0), 'owned', w.claimed_profile_id IS NOT NULL,
           'women', lw.name, 'men', lm.name)
    FROM world_clubs w JOIN countries c ON c.id = w.country_id
    LEFT JOIN world_leagues lw ON lw.id = w.women_league_id
    LEFT JOIN world_leagues lm ON lm.id = w.men_league_id
   WHERE w.id = p_id;
$$;
REVOKE ALL ON FUNCTION public.admin_world_club_row(uuid, bigint) FROM PUBLIC, anon, authenticated;

-- ── A crest that has to go ────────────────────────────────────────────────
-- An admin's crest is also the photo of the account that runs the club. When it
-- is removed for a complaint, for showing a person or for being offensive, it
-- leaves the account too and somebody has to tell the club (Legal and founder,
-- 2026-12-26). One row per club to tell; nothing is sent by itself.
CREATE TABLE public.world_crest_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid REFERENCES public.world_clubs(id) ON DELETE SET NULL,
  club_name text NOT NULL,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('complaint', 'person', 'offensive')),
  -- Another crest took its place; otherwise the account has no photo now.
  replaced boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  written_at timestamptz,
  written_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
CREATE INDEX idx_world_crest_notices_waiting ON public.world_crest_notices (created_at) WHERE written_at IS NULL;
CREATE INDEX idx_world_crest_notices_profile ON public.world_crest_notices (profile_id);
CREATE INDEX idx_world_crest_notices_club ON public.world_crest_notices (club_id);
ALTER TABLE public.world_crest_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.world_crest_notices FROM anon, authenticated;
COMMENT ON TABLE public.world_crest_notices IS 'Clubs to tell that Hockia removed the crest it had put as their account photo. Server only. Kept 12 months from the removal, written or not (Legal, 2026-12-26).';
SELECT cron.schedule('world_crest_notices_purge', '34 3 * * *', $$DELETE FROM public.world_crest_notices WHERE created_at < now() - interval '12 months'$$);

-- What removing a club's crest for good would touch. 'account': only the account
-- that runs the club shows it, and an admin uploaded it. 'kept': somebody else
-- shows it, or we do not know who uploaded it. 'free': nobody.
CREATE FUNCTION public.world_crest_use(p_club_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
      WHEN w.avatar_url IS NULL OR w.avatar_url NOT LIKE '%/world-club-logos/%' THEN NULL
      WHEN EXISTS (SELECT 1 FROM profiles p WHERE (p.avatar_url = w.avatar_url OR p.avatar_full_url = w.avatar_url) AND p.id IS DISTINCT FROM w.claimed_profile_id)
        OR EXISTS (SELECT 1 FROM world_clubs o WHERE o.avatar_url = w.avatar_url AND o.id <> w.id) THEN 'kept'
      WHEN NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = w.claimed_profile_id AND (p.avatar_url = w.avatar_url OR p.avatar_full_url = w.avatar_url)) THEN 'free'
      WHEN EXISTS (SELECT 1 FROM storage.objects f JOIN auth.users u ON u.id::text = coalesce(f.owner_id, f.owner::text)
                    WHERE f.bucket_id = 'world-club-logos' AND f.name = substring(w.avatar_url FROM '/world-club-logos/([^?]+)')
                      AND coalesce((u.raw_app_meta_data->>'is_admin')::boolean, false)) THEN 'account'
      ELSE 'kept' END
    FROM world_clubs w WHERE w.id = p_club_id;
$$;
REVOKE ALL ON FUNCTION public.world_crest_use(uuid) FROM PUBLIC, anon, authenticated;

-- Takes a crest off for good: off the club, off the account, and the club waits
-- to be told. The caller deletes the file when `delete` is true. `p_new`: the
-- crest that takes its place, or null.
CREATE FUNCTION public.admin_remove_crest_for_good(p_club_id uuid, p_old text, p_new text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w world_clubs; v_use text; v_notice uuid;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  SELECT * INTO w FROM world_clubs WHERE id = p_club_id FOR UPDATE;
  IF NOT FOUND OR w.avatar_url IS DISTINCT FROM p_old THEN RETURN jsonb_build_object('done', false, 'block', 'changed_later'); END IF;
  -- Before anything changes: the new crest also replaces the account's photo.
  v_use := public.world_crest_use(p_club_id);
  IF v_use = 'account' AND coalesce(p_reason, '') NOT IN ('complaint', 'person', 'offensive') THEN RETURN jsonb_build_object('done', false, 'block', 'reason'); END IF;

  UPDATE world_clubs SET avatar_url = p_new WHERE id = p_club_id;
  IF v_use = 'account' THEN
    IF p_new IS NULL THEN UPDATE profiles SET avatar_url = NULL, avatar_full_url = NULL WHERE id = w.claimed_profile_id AND avatar_url = p_old; END IF;
    INSERT INTO world_crest_notices (club_id, club_name, profile_id, reason, replaced)
    VALUES (p_club_id, w.club_name, w.claimed_profile_id, p_reason, p_new IS NOT NULL) RETURNING id INTO v_notice;
  END IF;
  RETURN jsonb_build_object('done', true, 'delete', v_use IN ('account', 'free'), 'notice', public.world_crest_notice(v_notice));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_remove_crest_for_good(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_crest_for_good(uuid, text, text, text) TO authenticated;

-- What the page needs to write to that club.
CREATE FUNCTION public.world_crest_notice(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object('id', x.id, 'club', x.club_name, 'account_id', x.profile_id, 'account', p.full_name, 'language', p.ui_language, 'reason', x.reason, 'replaced', x.replaced)
    FROM world_crest_notices x JOIN profiles p ON p.id = x.profile_id WHERE x.id = p_id;
$$;
REVOKE ALL ON FUNCTION public.world_crest_notice(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.admin_crest_notice_written(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  UPDATE world_crest_notices SET written_at = now(), written_by = (SELECT id FROM profiles WHERE id = auth.uid()) WHERE id = p_id AND written_at IS NULL;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_crest_notice_written(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_crest_notice_written(uuid) TO authenticated;

-- ── The page ────────────────────────────────────────────────────────────────
-- Each part on its own: one that fails comes back null and the page says so.
CREATE FUNCTION public.admin_get_clubs()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_head jsonb; v_claims jsonb; v_pairs jsonb; v_outside jsonb; v_uk jsonb; v_crests jsonb; v_invite jsonb; v_notices jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;

  BEGIN
    SELECT jsonb_build_object('clubs', count(*), 'added', count(*) FILTER (WHERE created_from = 'user' AND created_at > now() - interval '30 days'),
             'leagues', (SELECT count(*) FROM world_leagues), 'regions', (SELECT count(*) FROM world_provinces),
             'countries', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'n', x.n)), '[]')
                             FROM (SELECT c.id, c.code, count(*) AS n FROM world_clubs w JOIN countries c ON c.id = w.country_id GROUP BY 1, 2) x))
      INTO v_head FROM world_clubs;
  EXCEPTION WHEN OTHERS THEN v_head := NULL; END;

  BEGIN
    SELECT jsonb_build_object('n', count(*), 'week', count(*) FILTER (WHERE created_at > now() - interval '7 days'),
                              'different', count(*) FILTER (WHERE different), 'oldest', min(created_at))
      INTO v_claims FROM admin_world_open_claims();
  EXCEPTION WHEN OTHERS THEN v_claims := NULL; END;

  BEGIN
    WITH p AS MATERIALIZED (
      SELECT x.same_key, a.club_name AS a, b.club_name AS b, ca.code AS a_country, cb.code AS b_country
        FROM admin_world_club_pairs() x
        JOIN world_clubs a ON a.id = x.a_id JOIN countries ca ON ca.id = a.country_id
        JOIN world_clubs b ON b.id = x.b_id JOIN countries cb ON cb.id = b.country_id)
    SELECT jsonb_build_object('n', count(*),
             'example', (SELECT jsonb_build_object('a', a, 'b', b, 'a_country', a_country, 'b_country', b_country) FROM p ORDER BY same_key DESC, a_country <> b_country DESC, a LIMIT 1))
      INTO v_pairs FROM p;
    SELECT jsonb_build_object('n', (SELECT count(*) FROM world_clubs w JOIN countries c ON c.id = w.country_id WHERE c.code = 'GB'),
             'country_id', (SELECT id FROM countries WHERE code = 'GB'),
             'twice', (SELECT count(*) FROM admin_world_club_pairs() x
                         JOIN world_clubs a ON a.id = x.a_id JOIN countries ca ON ca.id = a.country_id
                         JOIN world_clubs b ON b.id = x.b_id JOIN countries cb ON cb.id = b.country_id
                        WHERE x.same_key AND (ca.code = 'GB') <> (cb.code = 'GB'))) INTO v_uk;
  EXCEPTION WHEN OTHERS THEN v_pairs := NULL; v_uk := NULL; END;

  BEGIN
    SELECT jsonb_build_object('n', count(*), 'published', count(*) FILTER (WHERE published)) INTO v_outside FROM admin_world_outside_accounts();
  EXCEPTION WHEN OTHERS THEN v_outside := NULL; END;

  BEGIN
    WITH m AS MATERIALIZED (SELECT x.club_id, x.n, w.avatar_url IS NOT NULL AS crest, w.club_name FROM admin_world_club_members() x JOIN world_clubs w ON w.id = x.club_id),
    top AS (SELECT * FROM m WHERE NOT crest ORDER BY n DESC, club_name LIMIT 5),
    -- Goal of the founder (2026-12-26): half of them by 31 March 2027. `need`:
    -- the fewest crests that reach it, the clubs with most members first.
    walk AS (SELECT coalesce(sum(n) OVER (ORDER BY n DESC, club_name, club_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before FROM m WHERE NOT crest)
    SELECT jsonb_build_object('chosen', coalesce(sum(n), 0), 'with', coalesce(sum(n) FILTER (WHERE crest), 0), 'goal', 50,
             'need', (SELECT count(*) FROM walk WHERE before < (SELECT sum(n) * 0.5 - coalesce(sum(n) FILTER (WHERE crest), 0) FROM m)),
             'rows', (SELECT coalesce(jsonb_agg(admin_world_club_row(club_id, n) ORDER BY n DESC, club_name), '[]') FROM top))
      INTO v_crests FROM m;
  EXCEPTION WHEN OTHERS THEN v_crests := NULL; END;

  BEGIN
    WITH i AS MATERIALIZED (SELECT x.id, x.n, w.club_name FROM admin_world_clubs_to_invite() x JOIN world_clubs w USING (id))
    SELECT jsonb_build_object('n', count(*),
             'rows', (SELECT coalesce(jsonb_agg(admin_world_club_row(t.id, t.n) ORDER BY t.n DESC, t.club_name), '[]') FROM (SELECT * FROM i ORDER BY n DESC, club_name LIMIT 5) t))
      INTO v_invite FROM i;
  EXCEPTION WHEN OTHERS THEN v_invite := NULL; END;

  BEGIN
    SELECT coalesce(jsonb_agg(world_crest_notice(id) ORDER BY created_at), '[]') INTO v_notices FROM world_crest_notices x
     WHERE written_at IS NULL
       -- A blocked or frozen account cannot be written to: it waits until it is back.
       AND EXISTS (SELECT 1 FROM profiles p WHERE p.id = x.profile_id AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at));
  EXCEPTION WHEN OTHERS THEN v_notices := NULL; END;

  RETURN jsonb_build_object('notices', v_notices, 'head', v_head, 'claims', v_claims, 'pairs', v_pairs, 'outside', v_outside, 'uk', v_uk, 'crests', v_crests, 'invite', v_invite);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_clubs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_clubs() TO authenticated;

-- The directory: the clubs with most members first.
CREATE FUNCTION public.admin_list_clubs(p_search text DEFAULT NULL, p_country_id int DEFAULT NULL, p_owned boolean DEFAULT NULL, p_crest boolean DEFAULT NULL, p_invite boolean DEFAULT false, p_limit int DEFAULT 25, p_offset int DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_search text := nullif(btrim(lower(coalesce(p_search, ''))), '');
  v jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  WITH f AS MATERIALIZED (
    SELECT w.id, w.club_name, coalesce(m.n, 0) AS n
      FROM world_clubs w LEFT JOIN admin_world_club_members() m ON m.club_id = w.id
     WHERE (v_search IS NULL OR strpos(translate(lower(w.club_name), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'), translate(v_search, 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc')) > 0)
       AND (p_country_id IS NULL OR w.country_id = p_country_id)
       AND (p_owned IS NULL OR (w.claimed_profile_id IS NOT NULL) = p_owned)
       AND (p_crest IS NULL OR (w.avatar_url IS NOT NULL) = p_crest)
       AND (NOT coalesce(p_invite, false) OR w.id IN (SELECT i.id FROM admin_world_clubs_to_invite() i)))
  SELECT jsonb_build_object('total', (SELECT count(*) FROM f),
           'rows', (SELECT coalesce(jsonb_agg(admin_world_club_row(t.id, t.n) ORDER BY t.n DESC, t.club_name, t.id), '[]')
                      FROM (SELECT * FROM f ORDER BY n DESC, club_name, id LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0)) t))
    INTO v;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_clubs(text, int, boolean, boolean, boolean, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_clubs(text, int, boolean, boolean, boolean, int, int) TO authenticated;

-- One club, for the panel. `uses` are the raw counts the delete rule looks at.
CREATE FUNCTION public.admin_get_club(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  RETURN (SELECT jsonb_build_object('id', w.id, 'name', w.club_name, 'crest', w.avatar_url, 'crest_use', public.world_crest_use(w.id), 'country_id', w.country_id, 'region_id', w.province_id,
             'region', (SELECT name FROM world_provinces WHERE id = w.province_id),
             'women', (SELECT name FROM world_leagues WHERE id = w.women_league_id), 'men', (SELECT name FROM world_leagues WHERE id = w.men_league_id),
             'women_league_id', w.women_league_id, 'men_league_id', w.men_league_id,
             'members', coalesce((SELECT m.n FROM admin_world_club_members() m WHERE m.club_id = w.id), 0),
             'owner', (SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'photo', p.avatar_url) FROM profiles p WHERE p.id = w.claimed_profile_id),
             'uses', jsonb_build_object(
               'members', (SELECT count(*) FROM profiles p WHERE p.current_world_club_id = w.id AND p.id IS DISTINCT FROM w.claimed_profile_id),
               'careers', (SELECT count(*) FROM career_history h WHERE h.world_club_id = w.id),
               'opportunities', (SELECT count(*) FROM opportunities o WHERE o.world_club_id = w.id)))
            FROM world_clubs w WHERE w.id = p_id);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_club(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_club(uuid) TO authenticated;

-- Clubs that look like the one being added.
CREATE FUNCTION public.admin_similar_clubs(p_name text, p_country_id int)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  IF length(btrim(coalesce(p_name, ''))) < 3 THEN RETURN '[]'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.club_name, 'country', x.code) ORDER BY x.s DESC, x.club_name), '[]')
            FROM (SELECT w.id, w.club_name, c.code, greatest(similarity(w.club_name_normalized, lower(btrim(p_name))),
                         CASE WHEN world_club_key(w.club_name) = world_club_key(p_name) AND world_club_key(p_name) <> '' THEN 1 ELSE 0 END) AS s
                    FROM world_clubs w JOIN countries c ON c.id = w.country_id
                   WHERE world_country_group(c.code) = (SELECT world_country_group(code) FROM countries WHERE id = p_country_id)
                   ORDER BY 4 DESC, 2 LIMIT 3) x
           WHERE x.s >= 0.5);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_similar_clubs(text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_similar_clubs(text, int) TO authenticated;

-- Club accounts by name, and the club each one already runs.
CREATE FUNCTION public.admin_find_club_accounts(p_search text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  IF length(btrim(coalesce(p_search, ''))) < 2 THEN RETURN '[]'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'photo', x.avatar_url, 'country', x.code, 'club', x.club_name) ORDER BY x.full_name), '[]')
            FROM (SELECT p.id, p.full_name, p.avatar_url, c.code, w.club_name
                    FROM profiles p
                    LEFT JOIN countries c ON c.id = coalesce(p.base_country_id, p.nationality_country_id)
                    LEFT JOIN world_clubs w ON w.claimed_profile_id = p.id
                   WHERE p.role = 'club' AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
                     AND strpos(translate(lower(p.full_name), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'), translate(lower(btrim(p_search)), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc')) > 0
                   ORDER BY p.full_name LIMIT 8) x);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_find_club_accounts(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_find_club_accounts(text) TO authenticated;

-- Who runs a club: an account, or nobody (null). All or nothing. The account
-- gets what it would get by claiming the club itself; the one before loses it.
CREATE FUNCTION public.admin_set_club_owner(p_club_id uuid, p_profile_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w world_clubs; v_other text; v_admin uuid;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  v_admin := (SELECT id FROM profiles WHERE id = auth.uid());
  IF p_profile_id IS NOT NULL THEN
    -- The same lock a club takes when it claims for itself.
    PERFORM pg_advisory_xact_lock(hashtext('world_club_claim:' || p_profile_id::text));
  END IF;
  SELECT * INTO w FROM world_clubs WHERE id = p_club_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('done', false, 'block', 'gone'); END IF;
  IF w.claimed_profile_id IS NOT DISTINCT FROM p_profile_id THEN RETURN jsonb_build_object('done', true); END IF;

  IF p_profile_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_profile_id AND role = 'club' AND NOT public.profile_is_hidden(is_blocked, frozen_minor_at)) THEN
      RETURN jsonb_build_object('done', false, 'block', 'not_a_club');
    END IF;
    SELECT club_name INTO v_other FROM world_clubs WHERE claimed_profile_id = p_profile_id LIMIT 1;
    IF FOUND THEN RETURN jsonb_build_object('done', false, 'block', 'has_club', 'club', v_other); END IF;
  END IF;

  IF w.claimed_profile_id IS NOT NULL THEN
    UPDATE world_club_claims SET status = 'revoked', reviewed_by = v_admin, reviewed_at = now()
     WHERE world_club_id = w.id AND profile_id = w.claimed_profile_id AND status IN ('pending', 'auto_approved', 'approved');
  END IF;
  -- The account that loses it: its own link goes with this (spread_world_club_change).
  UPDATE world_clubs SET is_claimed = p_profile_id IS NOT NULL, claimed_profile_id = p_profile_id, claimed_at = CASE WHEN p_profile_id IS NOT NULL THEN now() END
   WHERE id = w.id;

  IF p_profile_id IS NOT NULL THEN
    UPDATE profiles SET current_world_club_id = w.id, mens_league_id = w.men_league_id, womens_league_id = w.women_league_id, world_region_id = w.province_id,
           mens_league_division = (SELECT name FROM world_leagues WHERE id = w.men_league_id),
           womens_league_division = (SELECT name FROM world_leagues WHERE id = w.women_league_id)
     WHERE id = p_profile_id;
    -- A request that was waiting is answered by this.
    UPDATE world_club_claims SET status = 'approved', reviewed_by = v_admin, reviewed_at = now()
     WHERE world_club_id = w.id AND profile_id = p_profile_id AND status = 'pending';
    IF NOT FOUND THEN
      INSERT INTO world_club_claims (world_club_id, profile_id, action, status, reviewed_by, reviewed_at)
      VALUES (w.id, p_profile_id, 'admin_force_claim', 'auto_approved', v_admin, now());
    END IF;
  END IF;
  RETURN jsonb_build_object('done', true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_club_owner(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_club_owner(uuid, uuid) TO authenticated;
