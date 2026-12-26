-- New admin portal, "Clubes": two clubs that are the same one become one.
-- Rules confirmed by design on 2026-12-26, within admin-clubs-spec.md
-- (approved by the founder on 2026-12-24):
--   * Everything that points to the club that goes points to the one that
--     stays, in one transaction, blocked and test accounts too.
--   * The club with an account always stays. With two accounts: refused.
--   * Its name, leagues and crest stay; what it lacks comes from the other.
--   * Nobody is told and nothing is posted.
--   * No undo button. What moved is kept 12 months so that engineering can put
--     it back: SELECT world_club_merge_undo(<merge id>).
-- Rollback: supabase/rollbacks/20270105100000_admin_merge_clubs.down.sql
-- Probe: supabase/tests/security/admin_merge_clubs.probe.sql

-- Pairs an admin said are two clubs.
CREATE TABLE public.world_clubs_apart (
  a_id uuid NOT NULL REFERENCES public.world_clubs(id) ON DELETE CASCADE,
  b_id uuid NOT NULL REFERENCES public.world_clubs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);
CREATE INDEX idx_world_clubs_apart_b ON public.world_clubs_apart (b_id);
ALTER TABLE public.world_clubs_apart ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.world_clubs_apart FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.world_clubs_apart IS 'Clubs with a similar name that an admin marked as different. Server only.';

-- The link of a club that went opens the one that stayed. Two ids, no person.
CREATE TABLE public.world_club_redirects (
  old_id uuid PRIMARY KEY,
  club_id uuid NOT NULL REFERENCES public.world_clubs(id) ON DELETE CASCADE
);
CREATE INDEX idx_world_club_redirects_club ON public.world_club_redirects (club_id);
ALTER TABLE public.world_club_redirects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.world_club_redirects FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.world_club_redirects TO anon, authenticated;
CREATE POLICY "Anyone can follow an old club link" ON public.world_club_redirects FOR SELECT USING (true);

-- One row for each merge. The clubs as they were are in the change log, which
-- already forgets deleted accounts and is purged after 12 months: this goes
-- with it.
CREATE TABLE public.world_club_merges (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  kept_id uuid NOT NULL,
  kept_name text NOT NULL,
  gone_change bigint NOT NULL UNIQUE REFERENCES public.world_directory_changes(id) ON DELETE CASCADE,
  kept_change bigint REFERENCES public.world_directory_changes(id) ON DELETE SET NULL,
  undone_at timestamptz
);
CREATE INDEX idx_world_club_merges_kept_change ON public.world_club_merges (kept_change);
ALTER TABLE public.world_club_merges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.world_club_merges FROM PUBLIC, anon, authenticated;

-- What moved, by id. `account_id`: whose it is; a deleted account takes its
-- rows with it.
CREATE TABLE public.world_club_merge_rows (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  merge_id bigint NOT NULL REFERENCES public.world_club_merges(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('profile', 'career', 'opportunity', 'claim', 'notice', 'contact', 'post', 'feed', 'redirect')),
  row_id uuid NOT NULL,
  account_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Its copy of the name was changed too; this is what it said.
  old_name text
);
CREATE INDEX idx_world_club_merge_rows_merge ON public.world_club_merge_rows (merge_id, kind);
CREATE INDEX idx_world_club_merge_rows_account ON public.world_club_merge_rows (account_id);
ALTER TABLE public.world_club_merge_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.world_club_merge_rows FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.world_club_merge_rows IS 'Ids moved when two repeated clubs were merged, to undo a mistake. Server only. Purged with the change log after 12 months; an account that is deleted leaves at once.';

-- ── Functions of the parts before, with what a merge adds ───────────────────
CREATE OR REPLACE FUNCTION public.sync_world_club_avatar_to_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF nullif(current_setting('hockia.undo_of', true), '') IS NOT NULL THEN RETURN NEW; END IF;
  -- A merge gives a club the crest of the other one; the account keeps its photo.
  IF nullif(current_setting('hockia.merging', true), '') IS NOT NULL THEN RETURN NEW; END IF;
  -- Sync admin avatar upload to claimed club's profile
  IF NEW.avatar_url IS NOT NULL
     AND NEW.is_claimed = true
     AND NEW.claimed_profile_id IS NOT NULL
     AND (OLD.avatar_url IS DISTINCT FROM NEW.avatar_url)
  THEN
    UPDATE profiles
    SET avatar_url = NEW.avatar_url
    WHERE id = NEW.claimed_profile_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.world_change_block(p public.world_directory_changes)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now jsonb;
BEGIN
  IF p.undone_at IS NOT NULL THEN RETURN 'undone'; END IF;
  -- Recovering the club that went would make an empty one.
  IF EXISTS (SELECT 1 FROM world_club_merges m WHERE m.gone_change = p.id) THEN RETURN 'merged'; END IF;
  IF p.action = 'added' THEN
    IF p.undo_of IS NULL THEN RETURN 'added'; END IF;
    RETURN CASE WHEN NOT EXISTS (SELECT 1 FROM world_clubs WHERE id = p.target_id::uuid) THEN 'gone' END;
  END IF;
  IF p.action = 'deleted' THEN
    IF p.kind <> 'club' THEN RETURN 'not_kept'; END IF;
    IF EXISTS (SELECT 1 FROM world_clubs WHERE id = p.target_id::uuid) THEN RETURN 'changed_later'; END IF;
    IF EXISTS (SELECT 1 FROM world_clubs WHERE club_name_normalized = p.old_data->>'club_name_normalized' AND country_id = (p.old_data->>'country_id')::int
                 AND coalesce(province_id, 0) = coalesce((p.old_data->>'province_id')::int, 0)) THEN RETURN 'name_taken'; END IF;
    RETURN NULL;
  END IF;
  -- The value to go back to was an account's and left with it.
  IF p.account_removed THEN RETURN 'account_removed'; END IF;
  -- Giving a club back to an account is done from the club, not from here.
  IF p.new_data ? 'claimed_profile_id' OR (p.kind = 'claim' AND p.new_data ? 'status') THEN RETURN 'owner'; END IF;

  v_now := CASE p.kind
    WHEN 'club' THEN (SELECT to_jsonb(x) FROM world_clubs x WHERE id = p.target_id::uuid)
    WHEN 'claim' THEN (SELECT to_jsonb(x) FROM world_club_claims x WHERE id = p.target_id::uuid)
    WHEN 'league' THEN (SELECT to_jsonb(x) FROM world_leagues x WHERE id = p.target_id::int)
    ELSE (SELECT to_jsonb(x) FROM world_provinces x WHERE id = p.target_id::int) END;
  IF v_now IS NULL THEN RETURN 'gone'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(p.new_data) e WHERE v_now->e.key IS DISTINCT FROM e.value) THEN RETURN 'changed_later'; END IF;
  -- What it goes back to has to exist still.
  IF public.world_file_missing(p.old_data->>'avatar_url') THEN RETURN 'file_gone'; END IF;
  IF public.world_file_missing(p.owner_photo->'before'->>'avatar_url') THEN RETURN 'photo_gone'; END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_world_changes(p_club_id uuid DEFAULT NULL, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  RETURN (
    WITH page AS (
      SELECT c.* FROM world_directory_changes c WHERE p_club_id IS NULL OR c.club_id = p_club_id
       ORDER BY c.id DESC LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0)
    ),
    -- A deletion keeps the whole row; only what is shown leaves here.
    shown AS (
      SELECT p.id, s.side, jsonb_object_agg(e.key, CASE
               WHEN e.value = 'null'::jsonb THEN e.value
               WHEN e.key = 'country_id' THEN to_jsonb((SELECT code FROM countries WHERE id = (e.value #>> '{}')::int))
               WHEN e.key = 'province_id' THEN to_jsonb((SELECT name FROM world_provinces WHERE id = (e.value #>> '{}')::int))
               WHEN e.key IN ('men_league_id', 'women_league_id', 'parent_pyramid_id') THEN to_jsonb((SELECT name FROM world_leagues WHERE id = (e.value #>> '{}')::int))
               WHEN e.key = 'claimed_profile_id' THEN to_jsonb(coalesce((SELECT full_name FROM profiles WHERE id = (e.value #>> '{}')::uuid), ''))
               WHEN e.key IN ('avatar_url', 'verified_at', 'reviewed_at') THEN 'true'::jsonb
               ELSE e.value END) AS fields
        FROM page p
       CROSS JOIN LATERAL (VALUES ('old', p.old_data), ('new', p.new_data)) s(side, data)
       CROSS JOIN LATERAL jsonb_each(s.data) e
       WHERE p.action = 'edited'
       GROUP BY p.id, s.side
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM world_directory_changes c WHERE p_club_id IS NULL OR c.club_id = p_club_id),
      'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object(
          'id', p.id, 'at', p.created_at, 'kind', p.kind, 'action', p.action, 'name', p.name, 'club_id', p.club_id,
          'mine', p.admin_id IS NOT NULL AND p.admin_id = auth.uid(), 'admin', (SELECT full_name FROM profiles WHERE id = p.admin_id),
          'crest', (SELECT avatar_url FROM world_clubs WHERE id = p.club_id),
          'old', (SELECT fields FROM shown WHERE shown.id = p.id AND side = 'old'), 'new', (SELECT fields FROM shown WHERE shown.id = p.id AND side = 'new'),
          'merged_into', (SELECT coalesce(w.club_name, m.kept_name) FROM world_club_merges m LEFT JOIN world_clubs w ON w.id = m.kept_id WHERE m.gone_change = p.id),
          'merged_from', (SELECT g.name FROM world_club_merges m JOIN world_directory_changes g ON g.id = m.gone_change WHERE m.kept_change = p.id),
          -- The crest a merge left without a club, while its file is there: an
          -- admin can delete it before the 12 months.
          'spare_crest', (SELECT p.old_data->>'avatar_url' FROM world_club_merges m
             WHERE m.gone_change = p.id AND p.old_data->>'avatar_url' LIKE '%/storage/v1/object/public/world-club-logos/%' AND NOT public.world_file_missing(p.old_data->>'avatar_url')
               AND NOT EXISTS (SELECT 1 FROM world_clubs w WHERE w.avatar_url = p.old_data->>'avatar_url')
               AND NOT EXISTS (SELECT 1 FROM profiles f WHERE p.old_data->>'avatar_url' IN (f.avatar_url, f.avatar_full_url))),
          'is_undo', p.undo_of IS NOT NULL, 'owner_photo', p.owner_photo IS NOT NULL, 'block', (SELECT public.world_change_block(x) FROM world_directory_changes x WHERE x.id = p.id)) ORDER BY p.id DESC), '[]') FROM page p))
  );
END;
$$;

-- Without the pairs marked as different.
CREATE OR REPLACE FUNCTION public.admin_world_club_pairs()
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
   WHERE ((a.key = b.key AND a.key <> '') OR similarity(a.key, b.key) >= 0.6)
     AND NOT EXISTS (SELECT 1 FROM world_clubs_apart x WHERE x.a_id = a.id AND x.b_id = b.id);
$$;

CREATE OR REPLACE FUNCTION public.admin_world_clubs_to_invite()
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
          AND world_club_key(o.club_name) = world_club_key(w.club_name)
          AND NOT EXISTS (SELECT 1 FROM world_clubs_apart x WHERE x.a_id = least(o.id, w.id) AND x.b_id = greatest(o.id, w.id)));
$$;

-- ── The plan: what the page shows is what the merge does ────────────────────
-- A league belongs where the club is: its region, or its country.
CREATE FUNCTION public.world_league_fits(p_league_id int, p_country_id int, p_province_id int)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM world_leagues l WHERE l.id = p_league_id
                    AND CASE WHEN l.province_id IS NULL THEN l.country_id = p_country_id ELSE l.province_id = p_province_id END);
$$;
REVOKE ALL ON FUNCTION public.world_league_fits(int, int, int) FROM PUBLIC, anon, authenticated;

-- `p_place`: the club whose country and region stay. Null: the suggestion, a
-- nation before United Kingdom, else the club that stays.
CREATE FUNCTION public.world_club_merge_plan(p_kept uuid, p_gone uuid, p_place uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k world_clubs; g world_clubs; pl world_clubs; v_kc text; v_gc text;
  v_choose text; v_country int; v_region int; v_w int; v_m int; v_w_lost int; v_m_lost int; v_crest text;
BEGIN
  SELECT * INTO k FROM world_clubs WHERE id = p_kept;
  SELECT * INTO g FROM world_clubs WHERE id = p_gone;
  IF k.id IS NULL OR g.id IS NULL OR k.id = g.id THEN RETURN jsonb_build_object('block', 'gone'); END IF;
  IF g.claimed_profile_id IS NOT NULL THEN
    RETURN jsonb_build_object('block', CASE WHEN k.claimed_profile_id IS NOT NULL THEN 'both_owned' ELSE 'owned_goes' END);
  END IF;
  SELECT code INTO v_kc FROM countries WHERE id = k.country_id;
  SELECT code INTO v_gc FROM countries WHERE id = g.country_id;
  IF world_country_group(v_kc) IS DISTINCT FROM world_country_group(v_gc) THEN RETURN jsonb_build_object('block', 'far'); END IF;

  v_choose := CASE WHEN k.country_id <> g.country_id THEN 'country' WHEN k.province_id <> g.province_id THEN 'region' END;
  pl := CASE WHEN p_place = g.id OR (p_place IS NULL AND v_kc = 'GB' AND v_gc <> 'GB') THEN g ELSE k END;
  v_country := pl.country_id;
  v_region := CASE WHEN v_choose IS NULL THEN coalesce(k.province_id, g.province_id) ELSE pl.province_id END;

  v_w := CASE WHEN world_league_fits(k.women_league_id, v_country, v_region) THEN k.women_league_id WHEN world_league_fits(g.women_league_id, v_country, v_region) THEN g.women_league_id END;
  v_m := CASE WHEN world_league_fits(k.men_league_id, v_country, v_region) THEN k.men_league_id WHEN world_league_fits(g.men_league_id, v_country, v_region) THEN g.men_league_id END;
  -- Lost: what the merged club would have had, and cannot have there.
  v_w_lost := coalesce(k.women_league_id, g.women_league_id); IF world_league_fits(v_w_lost, v_country, v_region) THEN v_w_lost := NULL; END IF;
  v_m_lost := coalesce(k.men_league_id, g.men_league_id); IF world_league_fits(v_m_lost, v_country, v_region) THEN v_m_lost := NULL; END IF;
  v_crest := CASE WHEN g.avatar_url IS NULL THEN NULL WHEN k.avatar_url IS NULL THEN 'takes' WHEN k.avatar_url <> g.avatar_url THEN 'two' END;

  RETURN jsonb_build_object(
    'choose', v_choose, 'place', pl.id, 'country_id', v_country, 'region_id', v_region, 'women_id', v_w, 'men_id', v_m,
    'women', jsonb_build_object('name', (SELECT name FROM world_leagues WHERE id = v_w), 'from', CASE WHEN v_w IS NULL THEN NULL WHEN v_w = k.women_league_id THEN 'kept' ELSE 'other' END),
    'men', jsonb_build_object('name', (SELECT name FROM world_leagues WHERE id = v_m), 'from', CASE WHEN v_m IS NULL THEN NULL WHEN v_m = k.men_league_id THEN 'kept' ELSE 'other' END),
    'lost', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'region', r.name, 'country', c.code) ORDER BY l.name), '[]')
               FROM world_leagues l LEFT JOIN world_provinces r ON r.id = l.province_id LEFT JOIN countries c ON c.id = coalesce(r.country_id, l.country_id)
              WHERE l.id IN (v_w_lost, v_m_lost)),
    'account', k.claimed_profile_id IS NOT NULL AND (v_w, v_m, v_region) IS DISTINCT FROM (k.women_league_id, k.men_league_id, k.province_id),
    'owned', k.claimed_profile_id IS NOT NULL, 'crest', v_crest,
    'counts', jsonb_build_object(
      'profiles', (SELECT count(*) FROM profiles WHERE current_world_club_id = g.id),
      'careers', (SELECT count(*) FROM career_history WHERE world_club_id = g.id),
      'opportunities', (SELECT count(*) FROM opportunities WHERE world_club_id = g.id)));
END;
$$;
REVOKE ALL ON FUNCTION public.world_club_merge_plan(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.admin_merge_preview(p_kept uuid, p_gone uuid, p_place uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  RETURN public.world_club_merge_plan(p_kept, p_gone, p_place);
END;
$$;

-- The page. A pair with an account first, then the ones with more people.
-- `profiles` counts every profile that chose the club, because all of them move.
CREATE FUNCTION public.admin_get_club_pairs()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  RETURN (
    WITH p AS MATERIALIZED (
      SELECT a_id, b_id, false AS apart FROM admin_world_club_pairs() UNION ALL SELECT a_id, b_id, true FROM world_clubs_apart
    ),
    u AS MATERIALIZED (
      SELECT w.id, w.claimed_profile_id IS NOT NULL AS owned, (SELECT count(*) FROM profiles x WHERE x.current_world_club_id = w.id) AS n,
             jsonb_build_object('id', w.id, 'name', w.club_name, 'country', c.code, 'region', r.name, 'crest', w.avatar_url, 'owned', w.claimed_profile_id IS NOT NULL,
               'women', wl.name, 'men', ml.name) AS j
        FROM world_clubs w JOIN countries c ON c.id = w.country_id LEFT JOIN world_provinces r ON r.id = w.province_id
        LEFT JOIN world_leagues wl ON wl.id = w.women_league_id LEFT JOIN world_leagues ml ON ml.id = w.men_league_id
       WHERE w.id IN (SELECT a_id FROM p UNION SELECT b_id FROM p)
    ),
    f AS (
      SELECT p.apart, a.owned <> b.owned AS one, a.n + b.n AS n, a.j->>'name' AS name, p.a_id,
             jsonb_build_object('a', a.j || jsonb_build_object('profiles', a.n), 'b', b.j || jsonb_build_object('profiles', b.n)) AS j
        FROM p JOIN u a ON a.id = p.a_id JOIN u b ON b.id = p.b_id
    )
    SELECT jsonb_build_object(
      'pairs', coalesce(jsonb_agg(f.j ORDER BY f.one DESC, f.n DESC, f.name, f.a_id) FILTER (WHERE NOT f.apart), '[]'),
      'apart', coalesce(jsonb_agg(f.j ORDER BY f.name, f.a_id) FILTER (WHERE f.apart), '[]')) FROM f);
END;
$$;

CREATE FUNCTION public.admin_set_clubs_apart(p_a uuid, p_b uuid, p_apart boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  IF p_apart THEN
    INSERT INTO world_clubs_apart (a_id, b_id) SELECT least(p_a, p_b), greatest(p_a, p_b)
     WHERE (SELECT count(*) FROM world_clubs WHERE id IN (p_a, p_b)) = 2 ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM world_clubs_apart WHERE a_id = least(p_a, p_b) AND b_id = greatest(p_a, p_b);
  END IF;
END;
$$;

-- `p_place` is required when the page asked which country or region stays.
CREATE FUNCTION public.admin_merge_clubs(p_kept uuid, p_gone uuid, p_place uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k world_clubs; g world_clubs; v jsonb; v_merge bigint; v_gone bigint; v_kept bigint; v_last bigint;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized: admin access required'; END IF;
  -- From here on nobody can choose, claim or change either of them.
  PERFORM 1 FROM world_clubs WHERE id IN (p_kept, p_gone) ORDER BY id FOR UPDATE;
  v := public.world_club_merge_plan(p_kept, p_gone, p_place);
  IF v ? 'block' THEN RETURN jsonb_build_object('done', false, 'block', v->>'block'); END IF;
  IF v->>'choose' IS NOT NULL AND (p_place IS NULL OR p_place NOT IN (p_kept, p_gone)) THEN RETURN jsonb_build_object('done', false, 'block', 'place'); END IF;
  SELECT * INTO k FROM world_clubs WHERE id = p_kept;
  SELECT * INTO g FROM world_clubs WHERE id = p_gone;

  CREATE TEMP TABLE moved (kind text, row_id uuid, account_id uuid, old_name text) ON COMMIT DROP;
  -- A copy of the name follows only when it still says the old one.
  WITH m AS (SELECT id, current_club AS was FROM profiles WHERE current_world_club_id = g.id FOR UPDATE),
       u AS (UPDATE profiles p SET current_world_club_id = k.id, current_club = CASE WHEN lower(btrim(m.was)) = lower(btrim(g.club_name)) THEN k.club_name ELSE m.was END FROM m WHERE p.id = m.id RETURNING p.id, m.was, p.current_club AS now)
  INSERT INTO moved SELECT 'profile', id, id, CASE WHEN was IS DISTINCT FROM now THEN was END FROM u;
  WITH m AS (SELECT id, club_name AS was FROM career_history WHERE world_club_id = g.id FOR UPDATE),
       u AS (UPDATE career_history c SET world_club_id = k.id, club_name = CASE WHEN lower(btrim(m.was)) = lower(btrim(g.club_name)) THEN k.club_name ELSE m.was END FROM m WHERE c.id = m.id RETURNING c.id, c.user_id, m.was, c.club_name AS now)
  INSERT INTO moved SELECT 'career', id, user_id, CASE WHEN was IS DISTINCT FROM now THEN was END FROM u;
  WITH m AS (SELECT id, organization_name AS was FROM opportunities WHERE world_club_id = g.id FOR UPDATE),
       u AS (UPDATE opportunities o SET world_club_id = k.id, organization_name = CASE WHEN lower(btrim(m.was)) = lower(btrim(g.club_name)) THEN k.club_name ELSE m.was END FROM m WHERE o.id = m.id RETURNING o.id, o.club_id, m.was, o.organization_name AS now)
  INSERT INTO moved SELECT 'opportunity', id, club_id, CASE WHEN was IS DISTINCT FROM now THEN was END FROM u;
  -- The same account waiting for both clubs: one request is enough.
  WITH u AS (UPDATE world_club_claims c SET world_club_id = k.id WHERE c.world_club_id = g.id
                AND NOT (c.status = 'pending' AND EXISTS (SELECT 1 FROM world_club_claims x WHERE x.world_club_id = k.id AND x.profile_id = c.profile_id AND x.status = 'pending')) RETURNING c.id, c.profile_id)
  INSERT INTO moved SELECT 'claim', id, profile_id FROM u;
  WITH u AS (UPDATE world_crest_notices SET club_id = k.id WHERE club_id = g.id RETURNING id, profile_id)
  INSERT INTO moved SELECT 'notice', id, profile_id FROM u;
  WITH u AS (UPDATE outreach_contacts SET world_club_id = k.id WHERE world_club_id = g.id RETURNING id)
  INSERT INTO moved SELECT 'contact', id FROM u;
  -- Posts that say where somebody moved keep the club's id inside. Notices do
  -- not, and are not touched: changing one can ring a phone again.
  WITH u AS (UPDATE user_posts SET metadata = jsonb_set(metadata, '{world_club_id}', to_jsonb(k.id)) WHERE metadata->>'world_club_id' = g.id::text RETURNING id, author_id)
  INSERT INTO moved SELECT 'post', id, author_id FROM u;
  WITH u AS (UPDATE home_feed_items SET metadata = metadata || CASE WHEN metadata->>'club_world_club_id' = g.id::text THEN jsonb_build_object('club_world_club_id', k.id) ELSE '{}' END
                                                             || CASE WHEN metadata->>'world_club_id' = g.id::text THEN jsonb_build_object('world_club_id', k.id) ELSE '{}' END
              WHERE g.id::text IN (metadata->>'club_world_club_id', metadata->>'world_club_id') RETURNING id, author_profile_id)
  INSERT INTO moved SELECT 'feed', id, author_profile_id FROM u;
  WITH u AS (UPDATE world_club_redirects SET club_id = k.id WHERE club_id = g.id RETURNING old_id)
  INSERT INTO moved SELECT 'redirect', old_id FROM u;

  -- The colours belong to the crest: they go where it goes.
  IF v->>'crest' = 'takes' THEN
    DELETE FROM world_club_crest_colors WHERE world_club_id = k.id;
    UPDATE world_club_crest_colors SET world_club_id = k.id WHERE world_club_id = g.id;
  END IF;

  -- The guard on this delete refuses if anything was left behind.
  SELECT coalesce(max(id), 0) INTO v_last FROM world_directory_changes;
  DELETE FROM world_clubs WHERE id = g.id;
  SELECT id INTO STRICT v_gone FROM world_directory_changes WHERE id > v_last AND kind = 'club' AND target_id = g.id::text AND action = 'deleted';
  -- It is part of the history of the club that stays.
  UPDATE world_directory_changes SET club_id = k.id WHERE id = v_gone;

  PERFORM set_config('hockia.merging', '1', true);
  UPDATE world_clubs SET country_id = (v->>'country_id')::int, province_id = (v->>'region_id')::int, women_league_id = (v->>'women_id')::int, men_league_id = (v->>'men_id')::int,
         avatar_url = coalesce(k.avatar_url, g.avatar_url)
   WHERE id = k.id AND (country_id, province_id, women_league_id, men_league_id, avatar_url)
         IS DISTINCT FROM ((v->>'country_id')::int, (v->>'region_id')::int, (v->>'women_id')::int, (v->>'men_id')::int, coalesce(k.avatar_url, g.avatar_url));
  PERFORM set_config('hockia.merging', '', true);
  SELECT id INTO v_kept FROM world_directory_changes WHERE id > v_gone AND kind = 'club' AND target_id = k.id::text AND action = 'edited';
  -- The account's photo did not change, so there is none to put back.
  UPDATE world_directory_changes SET owner_id = NULL, owner_photo = NULL WHERE id = v_kept;

  INSERT INTO world_club_redirects (old_id, club_id) VALUES (g.id, k.id);
  INSERT INTO world_club_merges (kept_id, kept_name, gone_change, kept_change) VALUES (k.id, k.club_name, v_gone, v_kept) RETURNING id INTO v_merge;
  INSERT INTO world_club_merge_rows (merge_id, kind, row_id, account_id, old_name) SELECT v_merge, kind, row_id, account_id, old_name FROM moved;
  DROP TABLE moved;
  RETURN jsonb_build_object('done', true, 'counts', v->'counts');
EXCEPTION
  WHEN unique_violation THEN RETURN jsonb_build_object('done', false, 'block', 'name_taken');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_merge_preview(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_club_pairs() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_clubs_apart(uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_merge_clubs(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_merge_preview(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_club_pairs() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_clubs_apart(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_merge_clubs(uuid, uuid, uuid) TO authenticated;

-- ── Putting it back, by engineering ─────────────────────────────────────────
-- Only what nobody changed since. Merges are undone from the last one back.
CREATE FUNCTION public.world_club_merge_undo(p_merge_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m world_club_merges; o jsonb; e world_directory_changes; k world_clubs; g world_clubs; b jsonb; v_n int; v_back int := 0; v_total int;
BEGIN
  SELECT * INTO m FROM world_club_merges WHERE id = p_merge_id FOR UPDATE;
  IF NOT FOUND OR m.undone_at IS NOT NULL THEN RAISE EXCEPTION 'No such merge, or already undone'; END IF;
  SELECT * INTO k FROM world_clubs WHERE id = m.kept_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The club that stayed is gone: undo the later merge first'; END IF;
  SELECT old_data INTO o FROM world_directory_changes WHERE id = m.gone_change;
  SELECT * INTO e FROM world_directory_changes WHERE id = m.kept_change AND undone_at IS NULL;

  -- The club that stayed, field by field, where it still says what the merge put.
  IF e.id IS NOT NULL THEN
    SELECT jsonb_object_agg(f.key, f.value) INTO b FROM jsonb_each(e.old_data) f WHERE to_jsonb(k)->f.key IS NOT DISTINCT FROM e.new_data->f.key;
    PERFORM set_config('hockia.merging', '1', true);
    UPDATE world_clubs w SET country_id = r.country_id, province_id = r.province_id, women_league_id = r.women_league_id, men_league_id = r.men_league_id, avatar_url = r.avatar_url
      FROM jsonb_populate_record(k, coalesce(b, '{}')) r WHERE w.id = k.id;
    PERFORM set_config('hockia.merging', '', true);
    -- The account's profile followed the merge; it goes back with it.
    UPDATE profiles p SET womens_league_id = w.women_league_id, mens_league_id = w.men_league_id, world_region_id = w.province_id
      FROM world_clubs w WHERE w.id = k.id AND p.id = k.claimed_profile_id
       AND (p.womens_league_id, p.mens_league_id, p.world_region_id) IS NOT DISTINCT FROM (k.women_league_id, k.men_league_id, k.province_id);
    UPDATE world_directory_changes SET undone_at = now() WHERE id = e.id;
  END IF;

  INSERT INTO world_clubs SELECT (jsonb_populate_record(NULL::world_clubs, o || jsonb_build_object(
      'claimed_profile_id', NULL, 'is_claimed', false, 'claimed_at', NULL,
      -- Its crest may have been deleted since.
      'avatar_url', CASE WHEN NOT public.world_file_missing(o->>'avatar_url') THEN o->>'avatar_url' END,
      'created_by', (SELECT id FROM profiles WHERE id = (o->>'created_by')::uuid), 'verified_by', (SELECT id FROM profiles WHERE id = (o->>'verified_by')::uuid),
      'province_id', (SELECT id FROM world_provinces WHERE id = (o->>'province_id')::int),
      'men_league_id', (SELECT id FROM world_leagues WHERE id = (o->>'men_league_id')::int),
      'women_league_id', (SELECT id FROM world_leagues WHERE id = (o->>'women_league_id')::int)))).*
  RETURNING * INTO g;
  DELETE FROM world_club_redirects WHERE old_id = g.id;
  UPDATE world_club_crest_colors c SET world_club_id = g.id
   WHERE c.world_club_id = k.id AND c.crest_url = g.avatar_url AND (SELECT avatar_url FROM world_clubs WHERE id = k.id) IS DISTINCT FROM g.avatar_url;

  UPDATE profiles p SET current_world_club_id = g.id, current_club = CASE WHEN r.old_name IS NOT NULL AND p.current_club = m.kept_name THEN r.old_name ELSE p.current_club END
    FROM world_club_merge_rows r WHERE r.merge_id = m.id AND r.kind = 'profile' AND p.id = r.row_id AND p.current_world_club_id = k.id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE career_history c SET world_club_id = g.id, club_name = CASE WHEN r.old_name IS NOT NULL AND c.club_name = m.kept_name THEN r.old_name ELSE c.club_name END
    FROM world_club_merge_rows r WHERE r.merge_id = m.id AND r.kind = 'career' AND c.id = r.row_id AND c.world_club_id = k.id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE opportunities x SET world_club_id = g.id, organization_name = CASE WHEN r.old_name IS NOT NULL AND x.organization_name = m.kept_name THEN r.old_name ELSE x.organization_name END
    FROM world_club_merge_rows r WHERE r.merge_id = m.id AND r.kind = 'opportunity' AND x.id = r.row_id AND x.world_club_id = k.id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE world_club_claims c SET world_club_id = g.id FROM world_club_merge_rows r
   WHERE r.merge_id = m.id AND r.kind = 'claim' AND c.id = r.row_id AND c.world_club_id = k.id AND c.profile_id IS DISTINCT FROM k.claimed_profile_id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE world_crest_notices c SET club_id = g.id FROM world_club_merge_rows r WHERE r.merge_id = m.id AND r.kind = 'notice' AND c.id = r.row_id AND c.club_id = k.id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE outreach_contacts c SET world_club_id = g.id FROM world_club_merge_rows r WHERE r.merge_id = m.id AND r.kind = 'contact' AND c.id = r.row_id AND c.world_club_id = k.id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE user_posts c SET metadata = jsonb_set(c.metadata, '{world_club_id}', to_jsonb(g.id)) FROM world_club_merge_rows r
   WHERE r.merge_id = m.id AND r.kind = 'post' AND c.id = r.row_id AND c.metadata->>'world_club_id' = k.id::text;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE home_feed_items c SET metadata = c.metadata || CASE WHEN c.metadata->>'club_world_club_id' = k.id::text THEN jsonb_build_object('club_world_club_id', g.id) ELSE '{}' END
                                                     || CASE WHEN c.metadata->>'world_club_id' = k.id::text THEN jsonb_build_object('world_club_id', g.id) ELSE '{}' END
    FROM world_club_merge_rows r WHERE r.merge_id = m.id AND r.kind = 'feed' AND c.id = r.row_id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;
  UPDATE world_club_redirects c SET club_id = g.id FROM world_club_merge_rows r WHERE r.merge_id = m.id AND r.kind = 'redirect' AND c.old_id = r.row_id AND c.club_id = k.id;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_back := v_back + v_n;

  SELECT count(*) INTO v_total FROM world_club_merge_rows WHERE merge_id = m.id;
  UPDATE world_club_merges SET undone_at = now() WHERE id = m.id;
  UPDATE world_directory_changes SET undone_at = now() WHERE id = m.gone_change;
  RETURN jsonb_build_object('club', g.id, 'back', v_back, 'moved', v_total);
END;
$$;
REVOKE ALL ON FUNCTION public.world_club_merge_undo(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.world_club_merge_undo(bigint) TO service_role;
