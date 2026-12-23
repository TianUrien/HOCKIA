-- Rollback for 20261223230000_opportunity_listing_takedown.sql
--
-- Listings taken down stay closed; they lose the mark, so members can read
-- them again as closed roles and their publishers can reopen them. Lift each
-- one on purpose (admin_restore_content) before running this if that matters.
DROP FUNCTION IF EXISTS public.admin_listing_takedown_state(uuid);
DROP TRIGGER IF EXISTS trg_guard_opportunity_takedown ON public.opportunities;
DROP FUNCTION IF EXISTS public.guard_opportunity_takedown();
ALTER POLICY "Members can view closed opportunities" ON public.opportunities
  USING (status = 'closed'::public.opportunity_status AND public.member_can_view_closed_opportunity(club_id));
ALTER TABLE public.opportunities DROP COLUMN IF EXISTS taken_down_at, DROP COLUMN IF EXISTS taken_down_by;
-- admin_takedown_content and admin_restore_content changed signature. Drop the
-- new ones, then restore the definitions and grants from
-- supabase/migrations/20261016200000_opportunity_cover_photos.sql.
DROP FUNCTION IF EXISTS public.admin_takedown_content(text, uuid, uuid, text, boolean, text);
DROP FUNCTION IF EXISTS public.admin_restore_content(uuid, boolean);
-- content_takedowns keeps the widened type check; it is harmless.
