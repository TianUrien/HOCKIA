-- Rollback for 20261208100000_admin_profile_emails.sql. Drops the admin
-- email function. The admin claim review queue calls it, so roll the client
-- back first (or the queue fails to load).

BEGIN;

DROP FUNCTION IF EXISTS public.admin_get_profile_emails(uuid[]);

COMMIT;
