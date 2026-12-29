-- Rollback for 20270106100000_admin_portal_opportunities.sql
-- Oportunidades > Resumen then says "No se pudo calcular"; the list keeps
-- working. Redeploy the previous web build to open on the list again.
DROP FUNCTION IF EXISTS public.admin_get_opportunities_summary();
