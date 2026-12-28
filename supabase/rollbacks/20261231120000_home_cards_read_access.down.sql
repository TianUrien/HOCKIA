-- Rollback of 20261231120000. ANY signed-in member can read the table again:
-- only with the founder's yes. Cards removed with an account do not come back.
BEGIN;
SET LOCAL lock_timeout = '10s';
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.home_feed_items TO anon, authenticated;
DO $do$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.get_home_feed(integer, integer, text, integer[], text[])', 'public.get_market_moves(integer)'] LOOP
    EXECUTE regexp_replace(pg_get_functiondef(fn::regprocedure), ' AND hfi2?\.author_profile_id IS NOT NULL', '', 'g');
  END LOOP;
END $do$;
CREATE OR REPLACE FUNCTION public.cleanup_feed_on_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE home_feed_items
  SET deleted_at = now()
  WHERE deleted_at IS NULL
    AND (
      (item_type = 'member_joined' AND source_id = OLD.id)
      OR (item_type = 'milestone_achieved' AND metadata->>'profile_id' = OLD.id::text)
    );
  RETURN OLD;
END;
$function$;
COMMIT;
