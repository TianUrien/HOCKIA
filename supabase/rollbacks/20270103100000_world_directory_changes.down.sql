-- Undoes 20270103100000_world_directory_changes. The list of changes is lost.
SELECT cron.unschedule('purge_world_directory_changes_daily');
DROP TRIGGER world_clubs_log_change ON public.world_clubs;
DROP TRIGGER world_leagues_log_change ON public.world_leagues;
DROP TRIGGER world_provinces_log_change ON public.world_provinces;
DROP TRIGGER world_club_claims_log_change ON public.world_club_claims;
DROP TRIGGER trg_clear_account_from_world_changes ON public.profiles;
DROP TRIGGER world_clubs_spread_change ON public.world_clubs;
DROP TRIGGER world_clubs_guard_delete ON public.world_clubs;
DROP TRIGGER world_leagues_guard_delete ON public.world_leagues;
DROP TRIGGER world_provinces_guard_delete ON public.world_provinces;
DROP FUNCTION public.admin_undo_world_change(bigint);
DROP FUNCTION public.admin_get_world_changes(uuid, integer, integer);
DROP FUNCTION public.world_change_block(public.world_directory_changes);
DROP FUNCTION public.purge_world_directory_changes();
DROP FUNCTION public.clear_account_from_world_changes();
DROP FUNCTION public.log_world_directory_change();
DROP FUNCTION public.spread_world_club_change();
DROP FUNCTION public.guard_world_directory_delete();
DROP TABLE public.world_directory_changes;
ALTER TABLE public.world_leagues DROP CONSTRAINT world_leagues_province_id_fkey;
ALTER TABLE public.world_leagues ADD CONSTRAINT world_leagues_province_id_fkey
  FOREIGN KEY (province_id) REFERENCES public.world_provinces(id) ON DELETE CASCADE;
