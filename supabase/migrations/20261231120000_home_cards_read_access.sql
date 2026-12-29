-- Tighten read access to Home cards, and remove a member's cards with the account.
-- Every reader of home_feed_items is a SECURITY DEFINER function; no client,
-- installed app or edge function reads the table itself.
-- Rollback: supabase/rollbacks/20261231120000_home_cards_read_access.down.sql
-- Probe:    supabase/tests/security/home_cards_read_access.probe.sql
BEGIN;
SET LOCAL lock_timeout = '10s';

REVOKE ALL ON TABLE public.home_feed_items FROM PUBLIC, anon, authenticated;

-- The two older readers, still called by a few installed versions, only show
-- cards whose author still exists: the foreign key empties the author when the
-- account goes. They already leave out blocked and frozen accounts.
DO $do$
DECLARE
  f record; v_def text; v_n int;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('public.get_home_feed(integer, integer, text, integer[], text[])', 4),
    ('public.get_market_moves(integer)', 1)) AS x(fn, times)
  LOOP
    v_def := pg_get_functiondef(f.fn::regprocedure);
    CONTINUE WHEN v_def LIKE '%.author_profile_id IS NOT NULL%';
    SELECT count(*) INTO v_n FROM regexp_matches(v_def, 'hfi2?\.deleted_at IS NULL', 'g');
    IF v_n <> f.times THEN RAISE EXCEPTION '% has % places to change, expected %', f.fn, v_n, f.times; END IF;
    EXECUTE regexp_replace(v_def, '(hfi2?)\.deleted_at IS NULL', '\1.deleted_at IS NULL AND \1.author_profile_id IS NOT NULL', 'g');
  END LOOP;
END $do$;

-- When an account is deleted: its cards, the cards that name it, its place in
-- the weekly digest, other members' reminders about it, and its number in usage
-- events. Before the row goes, so the author is still written on the cards.
CREATE OR REPLACE FUNCTION public.cleanup_feed_on_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_id constant text := OLD.id::text;
BEGIN
  DELETE FROM home_feed_items h
   WHERE h.author_profile_id = OLD.id
      OR (h.item_type = 'member_joined' AND h.source_id = OLD.id)
      OR v_id IN (h.metadata->>'profile_id', h.metadata->>'player_id', h.metadata->>'uploader_id', h.metadata->>'referee_id', h.metadata->>'club_id');

  UPDATE home_feed_items h
     SET metadata = jsonb_set(h.metadata, '{member_ids}', (h.metadata->'member_ids') - v_id)
   WHERE h.item_type = 'members_digest' AND h.metadata->'member_ids' ? v_id;

  DELETE FROM user_pulse_items u WHERE u.metadata->>'friend_id' = v_id;

  -- The events stay, without the number, so the counts still work.
  UPDATE events e SET resolved_user_id = NULL WHERE e.resolved_user_id = OLD.id;
  UPDATE events e SET entity_id = NULL WHERE e.entity_type = 'profile' AND e.entity_id = OLD.id;

  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION public.cleanup_feed_on_profile_delete() FROM PUBLIC, anon, authenticated;

-- Cards of accounts that no longer exist leave the readers now. Nothing is
-- deleted here.
UPDATE public.home_feed_items h
   SET deleted_at = now()
 WHERE h.deleted_at IS NULL
   AND h.author_profile_id IS NULL
   AND h.item_type = 'open_to_play_confirmed'
   AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id::text = h.metadata->>'player_id');

COMMIT;
