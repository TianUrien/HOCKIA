-- Account deletion: stop the audit log from blocking it.
--
-- admin_audit_logs.admin_id references auth.users(id) with no ON DELETE
-- action, and it is NOT NULL. The table started as an admin-only log, but
-- member actions write to it too with the member as the actor (user_block,
-- content_report, moderation of the member's own posts and comments). Any
-- member with one of those rows could not delete their account: delete-account
-- removes the profile data first and then auth.admin.deleteUser() fails with
--   update or delete on table "users" violates foreign key constraint
--   "admin_audit_logs_admin_id_fkey"
-- which leaves a half-deleted account (auth user without a profile). Seen in
-- production on 2026-12-04. It is the only foreign key in public that points
-- at auth.users or profiles without CASCADE / SET NULL.
--
-- Change: the audit row survives and loses its actor (ON DELETE SET NULL), so
-- the column becomes nullable. The log stays immutable for clients: the
-- UPDATE/DELETE policies are untouched, the SET NULL is done by the foreign
-- key itself. Readers already LEFT JOIN profiles on admin_id, so a row without
-- an actor shows with an empty name.
--
-- Rollback: supabase/rollbacks/20261207120000_audit_log_allows_account_deletion.down.sql

ALTER TABLE public.admin_audit_logs
  ALTER COLUMN admin_id DROP NOT NULL;

ALTER TABLE public.admin_audit_logs
  DROP CONSTRAINT IF EXISTS admin_audit_logs_admin_id_fkey;

ALTER TABLE public.admin_audit_logs
  ADD CONSTRAINT admin_audit_logs_admin_id_fkey
  FOREIGN KEY (admin_id) REFERENCES auth.users(id) ON DELETE SET NULL;
