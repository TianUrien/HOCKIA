-- Rollback for 20261225100000_admin_portal_today.sql
-- Removes the Hoy page's function and the two base sets. Nothing else reads
-- them yet. The Hoy page then shows "No se pudo calcular"; redeploy the
-- previous web build to bring the old Overview back.
DROP FUNCTION IF EXISTS public.admin_get_today();
DROP FUNCTION IF EXISTS public.admin_base_applications();
DROP FUNCTION IF EXISTS public.admin_base_members();
