-- Rollback for 20270101100000_admin_portal_goals.sql
-- Objetivos then says "No se pudo calcular" on its charts; redeploy the
-- previous web build to bring the waiting page back. Hoy does not change.
DROP FUNCTION IF EXISTS public.admin_get_goals();
