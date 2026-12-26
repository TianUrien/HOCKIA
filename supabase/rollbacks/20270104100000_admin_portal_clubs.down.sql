-- Rollback of 20270104100000_admin_portal_clubs. Functions only: no data.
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
