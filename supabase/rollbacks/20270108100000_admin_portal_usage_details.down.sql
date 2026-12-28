-- Undoes 20270108100000_admin_portal_usage_details.sql. No data is touched.
DROP FUNCTION IF EXISTS public.admin_get_usage_messages();
DROP FUNCTION IF EXISTS public.admin_get_usage_active();
DROP FUNCTION IF EXISTS public.admin_get_usage_retention();
DROP FUNCTION IF EXISTS public.admin_base_own_accounts();
