-- Undoes 20270109100000_admin_portal_costs.sql. It DELETES the list of costs,
-- its history and the limits: copy them first if they are needed.
DROP FUNCTION IF EXISTS public.admin_get_costs();
DROP FUNCTION IF EXISTS public.admin_save_cost(uuid, jsonb);
DROP FUNCTION IF EXISTS public.admin_delete_cost(uuid);
DROP FUNCTION IF EXISTS public.admin_confirm_costs();
DROP FUNCTION IF EXISTS public.admin_save_cost_limit(uuid, jsonb);
DROP FUNCTION IF EXISTS public.admin_delete_cost_limit(uuid);
DROP TABLE IF EXISTS public.admin_cost_limits;
DROP TABLE IF EXISTS public.admin_cost_changes;
DROP TABLE IF EXISTS public.admin_costs;
DROP FUNCTION IF EXISTS public.admin_cost_text(text);
DROP FUNCTION IF EXISTS public.admin_cost_monthly(numeric, text);
