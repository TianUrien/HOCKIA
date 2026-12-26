-- Rollback of 20270104110000_admin_portal_clubs_lists. Functions only: no data.
DROP TRIGGER world_leagues_spread_name ON public.world_leagues;
DROP FUNCTION public.spread_world_league_name();
DROP FUNCTION public.admin_move_league(int, int);
DROP FUNCTION public.admin_assign_league(int, boolean, boolean, uuid[]);
DROP FUNCTION public.admin_clubs_to_assign(int);
DROP FUNCTION public.admin_get_leagues();
DROP FUNCTION public.admin_add_club_for_account(uuid, boolean);
DROP FUNCTION public.admin_list_outside_accounts();
DROP FUNCTION public.admin_world_outside_matches();
DROP FUNCTION public.admin_revoke_claim(uuid);
DROP FUNCTION public.admin_review_claims(uuid[]);
DROP FUNCTION public.admin_list_open_claims();
