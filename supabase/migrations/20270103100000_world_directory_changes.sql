-- New admin portal, section Clubes, first part: correct the directory without
-- risk (approved by the founder on 2026-12-24, admin-clubs-spec.md).
--
-- The rules live on the tables, so they also hold for the page in use today:
--   1. Every change an admin makes to a club, a league, a region or a claim is
--      written down: who, when, before and after. Kept 12 months.
--   2. A corrected name reaches the members, their history and the
--      opportunities linked to that club, when they still show the old name.
--   3. The leagues and the region of a claimed club reach the account that
--      runs it, and taking a club from an account clears that account's link.
--   4. A club, league or region that somebody uses cannot be deleted. Deleting
--      a region no longer deletes its leagues.
-- Rollback: supabase/rollbacks/20270103100000_world_directory_changes.down.sql

CREATE TABLE public.world_directory_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  admin_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('club', 'league', 'region', 'claim')),
  target_id text NOT NULL,
  club_id uuid,
  name text NOT NULL,
  action text NOT NULL CHECK (action IN ('added', 'edited', 'deleted')),
  old_data jsonb,
  new_data jsonb,
  undo_of bigint REFERENCES public.world_directory_changes(id) ON DELETE SET NULL,
  undone_at timestamptz,
  -- A deleted account was named in this row; its id is no longer here.
  account_removed boolean NOT NULL DEFAULT false,
  -- A new crest also replaces the photo of the account that runs the club:
  -- {"before": {"avatar_url", "avatar_full_url"}, "after": "<url>"}.
  owner_id uuid,
  owner_photo jsonb
);
COMMENT ON TABLE public.world_directory_changes IS
  'What an admin changed in the club directory. An edit keeps only the fields that changed; a deletion keeps the whole row. Read and undone through admin functions. Purged after 12 months.';
ALTER TABLE public.world_directory_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.world_directory_changes FROM PUBLIC, anon, authenticated;
CREATE INDEX idx_world_directory_changes_created ON public.world_directory_changes (created_at DESC, id DESC);
CREATE INDEX idx_world_directory_changes_club ON public.world_directory_changes (club_id, id DESC) WHERE club_id IS NOT NULL;

-- ── 1. Writing it down ──────────────────────────────────────────────────────
CREATE FUNCTION public.log_world_directory_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_row jsonb := coalesce(v_new, v_old);
  v_kind text := TG_ARGV[0];
  v_fields text[] := string_to_array(TG_ARGV[1], ',');
  v_before jsonb; v_after jsonb;
  v_club uuid; v_name text; v_owner uuid; v_photo jsonb;
BEGIN
  -- Members, owners and jobs have their own trail; this one is the admins'.
  IF NOT coalesce(public.is_platform_admin(), false) THEN RETURN NULL; END IF;

  -- An account that is being deleted empties its club by itself. That is not a
  -- correction, and its id must not be written down after the account left.
  IF v_kind = 'club' AND TG_OP = 'UPDATE' AND NOT EXISTS (SELECT 1 FROM profiles WHERE id = (v_old->>'claimed_profile_id')::uuid) THEN
    v_old := jsonb_set(v_old, '{claimed_profile_id}', 'null');
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(f, v_old->f), jsonb_object_agg(f, v_new->f) INTO v_before, v_after
      FROM unnest(v_fields) f WHERE v_old->f IS DISTINCT FROM v_new->f;
    IF v_before IS NULL THEN RETURN NULL; END IF;
  ELSE
    v_before := v_old; v_after := v_new;
  END IF;

  v_club := CASE v_kind WHEN 'club' THEN (v_row->>'id')::uuid WHEN 'claim' THEN (v_row->>'world_club_id')::uuid END;
  v_name := CASE v_kind WHEN 'club' THEN v_row->>'club_name' WHEN 'claim' THEN (SELECT club_name FROM world_clubs WHERE id = v_club) ELSE v_row->>'name' END;
  -- A claim that goes with its deleted club is part of that deletion.
  IF v_name IS NULL THEN RETURN NULL; END IF;

  -- This runs before trg_sync_world_club_avatar copies the crest (by name), so
  -- the account's own photo is still there to be remembered.
  IF v_kind = 'club' AND v_before IS NOT NULL AND v_after->>'avatar_url' IS NOT NULL AND TG_OP = 'UPDATE' AND nullif(current_setting('hockia.undo_of', true), '') IS NULL THEN
    SELECT id, jsonb_build_object('before', jsonb_build_object('avatar_url', avatar_url, 'avatar_full_url', avatar_full_url), 'after', v_after->>'avatar_url')
      INTO v_owner, v_photo FROM profiles WHERE id = (v_new->>'claimed_profile_id')::uuid AND avatar_url IS DISTINCT FROM v_after->>'avatar_url';
  END IF;

  INSERT INTO world_directory_changes (admin_id, kind, target_id, club_id, name, action, old_data, new_data, undo_of, owner_id, owner_photo)
  VALUES ((SELECT id FROM profiles WHERE id = auth.uid()), v_kind, v_row->>'id', v_club, v_name,
          CASE TG_OP WHEN 'INSERT' THEN 'added' WHEN 'UPDATE' THEN 'edited' ELSE 'deleted' END,
          v_before, v_after, nullif(current_setting('hockia.undo_of', true), '')::bigint, v_owner, v_photo);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.log_world_directory_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_log_world_club_change AFTER INSERT OR UPDATE OR DELETE ON public.world_clubs
  FOR EACH ROW EXECUTE FUNCTION public.log_world_directory_change('club', 'club_name,country_id,province_id,men_league_id,women_league_id,avatar_url,claimed_profile_id,verified_at');
CREATE TRIGGER world_leagues_log_change AFTER INSERT OR UPDATE OR DELETE ON public.world_leagues
  FOR EACH ROW EXECUTE FUNCTION public.log_world_directory_change('league', 'name,tier,country_id,province_id,display_order,level_band_global,parent_pyramid_id');
CREATE TRIGGER world_provinces_log_change AFTER INSERT OR UPDATE OR DELETE ON public.world_provinces
  FOR EACH ROW EXECUTE FUNCTION public.log_world_directory_change('region', 'name,country_id,description,display_order');
CREATE TRIGGER world_club_claims_log_change AFTER UPDATE ON public.world_club_claims
  FOR EACH ROW EXECUTE FUNCTION public.log_world_directory_change('claim', 'status,reviewed_at');

-- ── 2 and 3. What a correction reaches ──────────────────────────────────────
CREATE FUNCTION public.spread_world_club_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.club_name IS DISTINCT FROM OLD.club_name THEN
    -- Only copies that still say the old name: what a member wrote stays.
    -- Capitals and outer spaces do not make it another name.
    UPDATE profiles SET current_club = NEW.club_name WHERE current_world_club_id = NEW.id AND lower(btrim(current_club)) = lower(btrim(OLD.club_name));
    UPDATE career_history SET club_name = NEW.club_name WHERE world_club_id = NEW.id AND lower(btrim(club_name)) = lower(btrim(OLD.club_name));
    UPDATE opportunities SET organization_name = NEW.club_name WHERE world_club_id = NEW.id AND lower(btrim(organization_name)) = lower(btrim(OLD.club_name));
  END IF;

  -- Depth 1 and an admin: when the owner edits their profile, that update is
  -- what brought us here, and it cannot be touched again from inside itself.
  IF pg_trigger_depth() > 1 OR NOT coalesce(public.is_platform_admin(), false) THEN RETURN NULL; END IF;

  IF OLD.claimed_profile_id IS NOT NULL AND NEW.claimed_profile_id IS DISTINCT FROM OLD.claimed_profile_id THEN
    UPDATE profiles SET current_world_club_id = NULL WHERE id = OLD.claimed_profile_id AND current_world_club_id = NEW.id;
  END IF;

  IF NEW.claimed_profile_id IS NOT NULL AND NEW.claimed_profile_id IS NOT DISTINCT FROM OLD.claimed_profile_id
     AND (NEW.men_league_id, NEW.women_league_id, NEW.province_id) IS DISTINCT FROM (OLD.men_league_id, OLD.women_league_id, OLD.province_id) THEN
    UPDATE profiles SET mens_league_id = NEW.men_league_id, womens_league_id = NEW.women_league_id, world_region_id = NEW.province_id
     WHERE id = NEW.claimed_profile_id
       AND (mens_league_id, womens_league_id, world_region_id) IS DISTINCT FROM (NEW.men_league_id, NEW.women_league_id, NEW.province_id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.spread_world_club_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER world_clubs_spread_change AFTER UPDATE ON public.world_clubs
  FOR EACH ROW EXECUTE FUNCTION public.spread_world_club_change();

-- While a change is taken back, admin_undo_world_change puts the crest and the
-- account's photo where each was. The two copies below would mix them.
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

CREATE OR REPLACE FUNCTION public.sync_profile_avatar_to_world_club()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF nullif(current_setting('hockia.undo_of', true), '') IS NOT NULL THEN RETURN NEW; END IF;
  -- Only act when avatar_url actually changed
  IF OLD.avatar_url IS DISTINCT FROM NEW.avatar_url AND NEW.avatar_url IS NOT NULL THEN
    UPDATE world_clubs
    SET avatar_url = NEW.avatar_url
    WHERE claimed_profile_id = NEW.id
      AND is_claimed = true;
  END IF;

  RETURN NEW;
END;
$$;

-- ── 4. Only what nobody uses can be deleted ─────────────────────────────────
CREATE FUNCTION public.guard_world_directory_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb;
BEGIN
  IF TG_TABLE_NAME = 'world_clubs' THEN
    v := jsonb_build_object(
      'owner', (OLD.claimed_profile_id IS NOT NULL)::int,
      'members', (SELECT count(*) FROM profiles WHERE current_world_club_id = OLD.id AND id IS DISTINCT FROM OLD.claimed_profile_id),
      'careers', (SELECT count(*) FROM career_history WHERE world_club_id = OLD.id),
      'opportunities', (SELECT count(*) FROM opportunities WHERE world_club_id = OLD.id));
  ELSIF TG_TABLE_NAME = 'world_leagues' THEN
    v := jsonb_build_object(
      'clubs', (SELECT count(*) FROM world_clubs WHERE OLD.id IN (men_league_id, women_league_id)),
      'members', (SELECT count(*) FROM profiles WHERE OLD.id IN (mens_league_id, womens_league_id)),
      'recruiting', (SELECT count(*) FROM recruiting_context WHERE competition_id = OLD.id),
      'leagues', (SELECT count(*) FROM world_leagues WHERE parent_pyramid_id = OLD.id));
  ELSE
    v := jsonb_build_object(
      'leagues', (SELECT count(*) FROM world_leagues WHERE province_id = OLD.id),
      'clubs', (SELECT count(*) FROM world_clubs WHERE province_id = OLD.id),
      'members', (SELECT count(*) FROM profiles WHERE world_region_id = OLD.id));
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each_text(v) WHERE value::int > 0) THEN
    RAISE EXCEPTION 'In use, it cannot be deleted' USING ERRCODE = 'P0001', DETAIL = 'world_directory_in_use', HINT = v::text;
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_world_directory_delete() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER world_clubs_guard_delete BEFORE DELETE ON public.world_clubs FOR EACH ROW EXECUTE FUNCTION public.guard_world_directory_delete();
CREATE TRIGGER world_leagues_guard_delete BEFORE DELETE ON public.world_leagues FOR EACH ROW EXECUTE FUNCTION public.guard_world_directory_delete();
CREATE TRIGGER world_provinces_guard_delete BEFORE DELETE ON public.world_provinces FOR EACH ROW EXECUTE FUNCTION public.guard_world_directory_delete();

ALTER TABLE public.world_leagues DROP CONSTRAINT world_leagues_province_id_fkey;
ALTER TABLE public.world_leagues ADD CONSTRAINT world_leagues_province_id_fkey
  FOREIGN KEY (province_id) REFERENCES public.world_provinces(id) ON DELETE RESTRICT;

-- ── A deleted account leaves these rows ─────────────────────────────────────
-- By the id itself, not by a list of fields: it can also be inside the address
-- of a crest that was the account's photo. Every way of deleting an account
-- ends here.
CREATE FUNCTION public.clear_account_from_world_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE world_directory_changes c
     SET old_data = (SELECT jsonb_object_agg(e.key, CASE WHEN strpos(e.value::text, OLD.id::text) > 0 THEN 'null'::jsonb ELSE e.value END) FROM jsonb_each(c.old_data) e),
         new_data = (SELECT jsonb_object_agg(e.key, CASE WHEN strpos(e.value::text, OLD.id::text) > 0 THEN 'null'::jsonb ELSE e.value END) FROM jsonb_each(c.new_data) e),
         account_removed = true
   WHERE strpos(coalesce(c.old_data::text, '') || coalesce(c.new_data::text, ''), OLD.id::text) > 0;
  UPDATE world_directory_changes SET owner_id = NULL, owner_photo = NULL WHERE owner_id = OLD.id OR strpos(owner_photo::text, OLD.id::text) > 0;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.clear_account_from_world_changes() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_clear_account_from_world_changes AFTER DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_account_from_world_changes();

-- ── Page "Cambios" ──────────────────────────────────────────────────────────
-- An address in our storage whose file is no longer there.
CREATE FUNCTION public.world_file_missing(p_url text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = split_part(x.path, '/', 1) AND o.name = substring(x.path FROM '/(.*)$'))
                     FROM (SELECT substring(p_url FROM '/storage/v1/object/public/([^?]+)') AS path) x WHERE x.path IS NOT NULL), false);
$$;
REVOKE ALL ON FUNCTION public.world_file_missing(text) FROM PUBLIC, anon, authenticated;

-- Can this change be taken back? Null when it can; otherwise why not. Taking
-- something back is a change like any other, so it can be taken back too.
CREATE FUNCTION public.world_change_block(p public.world_directory_changes)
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
REVOKE ALL ON FUNCTION public.world_change_block(public.world_directory_changes) FROM PUBLIC, anon, authenticated;

-- The latest changes, with names instead of ids.
CREATE FUNCTION public.admin_get_world_changes(p_club_id uuid DEFAULT NULL, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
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

-- Takes one change back. Refuses, and says why, instead of guessing.
CREATE FUNCTION public.admin_undo_world_change(p_change_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c world_directory_changes; v_block text; v_set text; v_table text; v_now jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  SELECT * INTO c FROM world_directory_changes WHERE id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('done', false, 'block', 'gone'); END IF;

  v_table := CASE c.kind WHEN 'club' THEN 'world_clubs' WHEN 'claim' THEN 'world_club_claims' WHEN 'league' THEN 'world_leagues' ELSE 'world_provinces' END;
  -- Nobody changes the row between the check and the write.
  EXECUTE format('SELECT 1 FROM public.%I WHERE id::text = $1 FOR UPDATE', v_table) USING c.target_id;
  v_block := public.world_change_block(c);
  IF v_block IS NOT NULL THEN RETURN jsonb_build_object('done', false, 'block', v_block); END IF;

  PERFORM set_config('hockia.undo_of', c.id::text, true);
  IF c.action = 'deleted' THEN
    INSERT INTO world_clubs SELECT (jsonb_populate_record(NULL::world_clubs, c.old_data
      || jsonb_build_object('claimed_profile_id', NULL, 'is_claimed', false, 'claimed_at', NULL,
           'created_by', (SELECT id FROM profiles WHERE id = (c.old_data->>'created_by')::uuid), 'verified_by', (SELECT id FROM profiles WHERE id = (c.old_data->>'verified_by')::uuid),
           'province_id', (SELECT id FROM world_provinces WHERE id = (c.old_data->>'province_id')::int),
           'men_league_id', (SELECT id FROM world_leagues WHERE id = (c.old_data->>'men_league_id')::int),
           'women_league_id', (SELECT id FROM world_leagues WHERE id = (c.old_data->>'women_league_id')::int)))).*;
  ELSIF c.action = 'added' THEN
    DELETE FROM world_clubs WHERE id = c.target_id::uuid;
  ELSE
    -- The column names come from the triggers above, never from the caller.
    SELECT string_agg(format('%I = r.%I', k, k), ', ') INTO v_set FROM jsonb_object_keys(c.old_data) k;
    IF c.old_data ? 'club_name' THEN v_set := v_set || ', club_name_normalized = lower(btrim(r.club_name))'; END IF;
    IF c.kind = 'claim' THEN v_set := v_set || ', reviewed_by = NULL'; END IF;
    EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I, $1) r WHERE t.id::text = $2', v_table, v_set, v_table) USING c.old_data, c.target_id;
  END IF;
  -- The account's own photo comes back when it still shows the one this change
  -- put there. If they chose another since, theirs stays.
  IF c.owner_photo IS NOT NULL THEN
    SELECT jsonb_build_object('avatar_url', p.avatar_url, 'avatar_full_url', p.avatar_full_url) INTO v_now
      FROM profiles p JOIN world_clubs w ON w.claimed_profile_id = p.id AND w.id = c.club_id
     WHERE p.id = c.owner_id AND p.avatar_url IS NOT DISTINCT FROM c.owner_photo->>'after';
    IF v_now IS NOT NULL THEN
      UPDATE profiles SET avatar_url = c.owner_photo->'before'->>'avatar_url', avatar_full_url = c.owner_photo->'before'->>'avatar_full_url' WHERE id = c.owner_id;
      UPDATE world_directory_changes SET owner_id = c.owner_id, owner_photo = jsonb_build_object('before', v_now, 'after', c.owner_photo->'before'->'avatar_url')
       WHERE id = (SELECT max(id) FROM world_directory_changes WHERE undo_of = c.id);
    END IF;
  END IF;
  PERFORM set_config('hockia.undo_of', '', true);
  UPDATE world_directory_changes SET undone_at = now() WHERE id = c.id;
  RETURN jsonb_build_object('done', true);
EXCEPTION
  WHEN foreign_key_violation THEN RETURN jsonb_build_object('done', false, 'block', 'gone');
  WHEN unique_violation THEN RETURN jsonb_build_object('done', false, 'block', 'name_taken');
  WHEN raise_exception THEN
    IF SQLERRM = 'In use, it cannot be deleted' THEN RETURN jsonb_build_object('done', false, 'block', 'in_use'); END IF;
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_world_changes(uuid, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_undo_world_change(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_world_changes(uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_undo_world_change(bigint) TO authenticated;

-- Does an account, or another club, show this file? Asked before the club gets
-- its new crest: that replaces the account's photo, and the answer would then
-- always be no. Definer, so that a hidden account counts too.
CREATE FUNCTION public.admin_world_crest_in_use(p_url text, p_club_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  RETURN EXISTS (SELECT 1 FROM profiles WHERE avatar_url = p_url OR avatar_full_url = p_url)
      OR EXISTS (SELECT 1 FROM world_clubs WHERE avatar_url = p_url AND id IS DISTINCT FROM p_club_id);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_world_crest_in_use(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_world_crest_in_use(text, uuid) TO authenticated;

-- The nightly sweep of unused photos, unchanged but for one more source.
CREATE OR REPLACE FUNCTION public.enqueue_orphaned_storage_objects(p_limit integer DEFAULT 500, p_min_age interval DEFAULT '30 days'::interval)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'storage'
AS $function$
DECLARE
  inserted_count INTEGER := 0;
BEGIN
  WITH avatar_refs AS (
    SELECT DISTINCT public.extract_storage_path(avatar_url, 'avatars') AS path
    FROM public.profiles
    WHERE avatar_url IS NOT NULL
    UNION
    -- The full-shape profile photo (20261023120000) is in use too.
    SELECT DISTINCT public.extract_storage_path(avatar_full_url, 'avatars') AS path
    FROM public.profiles
    WHERE avatar_full_url IS NOT NULL
    UNION
    -- The picked file kept next to a fitted crest or logo (client
    -- lib/orgImage.ts): <owner>/<kind>_fit_<stamp>.<ext> in avatar_url keeps
    -- <owner>/<kind>_orig_<stamp>.<ext> in use too.
    SELECT DISTINCT regexp_replace(
             public.extract_storage_path(avatar_url, 'avatars'),
             '/(crest|logo)_fit_([0-9]+\.[A-Za-z]+)$', '/\1_orig_\2') AS path
    FROM public.profiles
    WHERE avatar_url IS NOT NULL
      AND public.extract_storage_path(avatar_url, 'avatars') ~ '/(crest|logo)_fit_[0-9]+\.[A-Za-z]+$'
    UNION
    -- The photo a club account had before an admin's crest replaced it, while
    -- taking the crest back would restore it (20270103100000).
    SELECT DISTINCT k.path
      FROM public.world_directory_changes c
      JOIN public.profiles p ON p.id = c.owner_id AND p.avatar_url IS NOT DISTINCT FROM c.owner_photo->>'after'
     CROSS JOIN LATERAL (VALUES
        (public.extract_storage_path(c.owner_photo->'before'->>'avatar_url', 'avatars')),
        (public.extract_storage_path(c.owner_photo->'before'->>'avatar_full_url', 'avatars')),
        (regexp_replace(public.extract_storage_path(c.owner_photo->'before'->>'avatar_url', 'avatars'), '/(crest|logo)_fit_([0-9]+\.[A-Za-z]+)$', '/\1_orig_\2'))) k(path)
     WHERE c.undone_at IS NULL AND k.path IS NOT NULL
  ), gallery_refs AS (
    SELECT DISTINCT public.extract_storage_path(photo_url, 'gallery') AS path
    FROM public.gallery_photos
    WHERE photo_url IS NOT NULL
  ), club_refs AS (
    SELECT DISTINCT public.extract_storage_path(file_url, 'club-media') AS path
    FROM public.club_media
    WHERE file_url IS NOT NULL
  ), journey_refs AS (
    SELECT DISTINCT public.extract_storage_path(image_url, 'journey') AS path
    FROM public.career_history
    WHERE image_url IS NOT NULL
    UNION
    -- An umpire's appointment photo lives in the same bucket
    -- (<owner>/umpire/..., client UmpireAppointmentEditor.tsx).
    SELECT DISTINCT public.extract_storage_path(image_url, 'journey') AS path
    FROM public.umpire_appointments
    WHERE image_url IS NOT NULL
  ), cover_refs AS (
    -- A taken-down cover keeps its file for the 30-day restore window: the
    -- takedown's prior URL counts as a reference until it is restored or stale.
    SELECT DISTINCT public.extract_storage_path(cover_url, 'role-covers') AS path
    FROM public.opportunities
    WHERE cover_url IS NOT NULL
    UNION
    SELECT DISTINCT public.extract_storage_path(prior->>'cover_url', 'role-covers') AS path
    FROM public.content_takedowns
    WHERE content_type = 'opportunity' AND restored_at IS NULL
      AND created_at >= timezone('utc', now()) - interval '30 days'
  ), candidate_objects AS (
    SELECT bucket_id, name, reason
    FROM (
      SELECT o.bucket_id, o.name, 'orphaned avatar' AS reason
      FROM storage.objects o
      WHERE o.bucket_id = 'avatars'
        AND o.created_at < timezone('utc', now()) - p_min_age
        AND NOT EXISTS (SELECT 1 FROM avatar_refs ar WHERE ar.path = o.name)
      UNION ALL
      SELECT o.bucket_id, o.name, 'orphaned gallery photo' AS reason
      FROM storage.objects o
      WHERE o.bucket_id = 'gallery'
        AND o.created_at < timezone('utc', now()) - p_min_age
        AND NOT EXISTS (SELECT 1 FROM gallery_refs gr WHERE gr.path = o.name)
      UNION ALL
      SELECT o.bucket_id, o.name, 'orphaned club media' AS reason
      FROM storage.objects o
      WHERE o.bucket_id = 'club-media'
        AND o.created_at < timezone('utc', now()) - p_min_age
        AND NOT EXISTS (SELECT 1 FROM club_refs cr WHERE cr.path = o.name)
      UNION ALL
      SELECT o.bucket_id, o.name, 'orphaned journey image' AS reason
      FROM storage.objects o
      WHERE o.bucket_id = 'journey'
        AND o.created_at < timezone('utc', now()) - p_min_age
        AND NOT EXISTS (SELECT 1 FROM journey_refs jr WHERE jr.path = o.name)
      UNION ALL
      SELECT o.bucket_id, o.name, 'orphaned role cover' AS reason
      FROM storage.objects o
      WHERE o.bucket_id = 'role-covers'
        AND o.created_at < timezone('utc', now()) - p_min_age
        AND NOT EXISTS (SELECT 1 FROM cover_refs cv WHERE cv.path = o.name)
    ) collected
    ORDER BY bucket_id, name
    LIMIT p_limit
  ), inserted AS (
    INSERT INTO public.storage_cleanup_queue (bucket_id, object_path, reason)
    SELECT c.bucket_id, c.name, c.reason
    FROM candidate_objects c
    -- The grace clock starts at FIRST sighting: never touch queued_at on a
    -- re-scan (the nightly reset kept every row perpetually ineligible).
    ON CONFLICT (bucket_id, object_path) WHERE processed_at IS NULL DO UPDATE
      SET reason = EXCLUDED.reason,
          updated_at = timezone('utc', now())
    RETURNING id
  )
  SELECT COUNT(*) INTO inserted_count FROM inserted;

  RETURN COALESCE(inserted_count, 0);
END;
$function$;

-- ── 12 months ───────────────────────────────────────────────────────────────
-- A crest that was replaced stays while it can be put back. Then its file goes.
CREATE FUNCTION public.purge_world_directory_changes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  WITH gone AS (DELETE FROM world_directory_changes WHERE created_at < now() - interval '12 months' RETURNING old_data),
  files AS (
    INSERT INTO storage_cleanup_queue (bucket_id, object_path, reason)
    SELECT DISTINCT 'world-club-logos', substring(g.old_data->>'avatar_url' FROM '/world-club-logos/([^?]+)'), 'replaced club crest'
      FROM gone g
     WHERE g.old_data->>'avatar_url' LIKE '%/storage/v1/object/public/world-club-logos/%'
       AND NOT EXISTS (SELECT 1 FROM world_clubs w WHERE w.avatar_url = g.old_data->>'avatar_url')
       AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.avatar_url = g.old_data->>'avatar_url')
       -- A younger change can still go back to it.
       AND NOT EXISTS (SELECT 1 FROM world_directory_changes y WHERE y.created_at >= now() - interval '12 months'
                         AND (g.old_data->>'avatar_url' IN (y.old_data->>'avatar_url', y.new_data->>'avatar_url', y.owner_photo->'before'->>'avatar_url')))
    ON CONFLICT (bucket_id, object_path) WHERE processed_at IS NULL DO NOTHING
  )
  SELECT count(*) INTO v_deleted FROM gone;
  RETURN v_deleted;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_world_directory_changes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_world_directory_changes() TO service_role;
SELECT cron.schedule('purge_world_directory_changes_daily', '32 3 * * *', $cron$SELECT public.purge_world_directory_changes();$cron$);
