-- Rollback of 20270105100000_admin_merge_clubs. Merges already done stay done,
-- and can no longer be undone; old links of merged clubs stop working. Undo a
-- wrong merge before running this.
DROP FUNCTION public.world_club_merge_undo(bigint);
DROP FUNCTION public.admin_merge_clubs(uuid, uuid, uuid);
DROP FUNCTION public.admin_set_clubs_apart(uuid, uuid, boolean);
DROP FUNCTION public.admin_get_club_pairs();
DROP FUNCTION public.admin_merge_preview(uuid, uuid, uuid);
DROP FUNCTION public.world_club_merge_plan(uuid, uuid, uuid);
DROP FUNCTION public.world_league_fits(int, int, int);

CREATE OR REPLACE FUNCTION public.sync_world_club_avatar_to_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF nullif(current_setting('hockia.undo_of', true), '') IS NOT NULL THEN RETURN NEW; END IF;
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
          'is_undo', p.undo_of IS NOT NULL, 'owner_photo', p.owner_photo IS NOT NULL, 'block', (SELECT public.world_change_block(x) FROM world_directory_changes x WHERE x.id = p.id)) ORDER BY p.id DESC), '[]') FROM page p))
  );
END;
$$;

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
   WHERE (a.key = b.key AND a.key <> '') OR similarity(a.key, b.key) >= 0.6;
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
          AND world_club_key(o.club_name) = world_club_key(w.club_name));
$$;

DROP TABLE public.world_club_merge_rows;
DROP TABLE public.world_club_merges;
DROP TABLE public.world_club_redirects;
DROP TABLE public.world_clubs_apart;
