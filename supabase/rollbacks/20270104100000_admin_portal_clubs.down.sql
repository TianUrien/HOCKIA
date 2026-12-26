-- Rollback of 20270104100000_admin_portal_clubs. The list of clubs still to be
-- told goes with it: read world_crest_notices first and write to them.
SELECT cron.unschedule('world_crest_notices_purge');
DROP FUNCTION public.admin_set_club_owner(uuid, uuid);
DROP FUNCTION public.admin_find_club_accounts(text);
DROP FUNCTION public.admin_similar_clubs(text, int);
DROP FUNCTION public.admin_get_club(uuid);
DROP FUNCTION public.admin_list_clubs(text, int, boolean, boolean, boolean, int, int);
DROP FUNCTION public.admin_get_clubs();
DROP FUNCTION public.admin_world_club_row(uuid, bigint);
DROP FUNCTION public.admin_world_clubs_to_invite();
DROP FUNCTION public.admin_world_outside_accounts();
DROP FUNCTION public.admin_world_open_claims();
DROP FUNCTION public.admin_world_club_pairs();
DROP FUNCTION public.admin_world_club_members();
DROP FUNCTION public.world_country_group(text);
DROP FUNCTION public.world_club_key(text);
DROP FUNCTION public.admin_crest_notice_written(uuid);
DROP FUNCTION public.admin_remove_crest_for_good(uuid, text, text, text);
DROP FUNCTION public.world_crest_notice(uuid);
DROP FUNCTION public.world_crest_use(uuid);
DROP TABLE public.world_crest_notices;
