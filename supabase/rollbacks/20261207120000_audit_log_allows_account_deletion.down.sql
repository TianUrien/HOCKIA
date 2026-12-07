-- Rollback for 20261207120000_audit_log_allows_account_deletion.sql: puts the
-- foreign key back without an ON DELETE action. NOT NULL is restored only when
-- no row has lost its actor in the meantime (rows whose actor deleted their
-- account cannot get it back); otherwise the column stays nullable.

ALTER TABLE public.admin_audit_logs
  DROP CONSTRAINT IF EXISTS admin_audit_logs_admin_id_fkey;

ALTER TABLE public.admin_audit_logs
  ADD CONSTRAINT admin_audit_logs_admin_id_fkey
  FOREIGN KEY (admin_id) REFERENCES auth.users(id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_audit_logs WHERE admin_id IS NULL) THEN
    ALTER TABLE public.admin_audit_logs ALTER COLUMN admin_id SET NOT NULL;
  END IF;
END $$;
