-- ROLLBACK for 20261214120000_admin_application_status_breakdown.sql.
-- NOT a migration (this folder is never pushed). Only for an emergency.
-- Apply with:  psql "$DB_URL" -v ON_ERROR_STOP=1 -1 -f <this file>
-- then:        supabase migration repair --status reverted 20261214120000 --linked
--
-- The migration only added a new read-only admin function, so there is no
-- previous body to restore. Client note: a web build that calls it must be
-- rolled back first, or the admin chart shows its error state; the rest of the
-- admin Opportunities page keeps working.

DROP FUNCTION IF EXISTS public.admin_get_application_status_breakdown(opportunity_status, integer, text, opportunity_type, text, boolean);
