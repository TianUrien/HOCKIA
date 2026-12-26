-- Rollback for 20270107100000_admin_portal_usage.sql. Deploy a web build without the Uso page first.
DROP FUNCTION IF EXISTS public.admin_get_usage_summary();
