-- Reports are kept for 12 months after an account is deleted.
--
-- Before: user_reports.target_id and reporter_id were both ON DELETE CASCADE.
-- Someone reported for harassment could delete their account and erase every
-- report about them before an admin read it; a reporter deleting theirs erased
-- what they had reported.
--
-- Founder decisions, 2026-12-23:
--   * the reported account is deleted -> keep the report 12 months;
--   * the reporter deletes their account -> keep the report the same period,
--     without their name or account details;
--   * count from the first of the two deletions; a later one does not restart
--     the period.
--
-- What is kept about a deleted reported account, and nothing else: display
-- name, role, and a keyed hash of the account's email (written by the server
-- functions that delete accounts, with a secret the database never sees). The
-- hash only lets an admin be shown "this may be the same person"; nothing is
-- blocked automatically on it. No country, no photo, no profile id.
--
-- That identity lives in its own table, readable by nobody through the API:
-- a reporter can read their own user_reports rows (RLS), and must not be able
-- to read it there.
SET search_path = public;

-- 1. Identity kept for a deleted account that had reports against it ----------
CREATE TABLE IF NOT EXISTS public.deleted_reported_accounts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Set while the deletion is in flight so the reports can be linked; cleared
  -- the moment the profile row goes.
  former_profile_id uuid UNIQUE,
  display_name      text,
  role              text,
  identity_hash     text,
  staged_at         timestamptz NOT NULL DEFAULT timezone('utc', now()),
  deleted_at        timestamptz
);

ALTER TABLE public.deleted_reported_accounts ENABLE ROW LEVEL SECURITY;
-- No policies: only SECURITY DEFINER functions touch it.
REVOKE ALL ON TABLE public.deleted_reported_accounts FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS idx_deleted_reported_accounts_hash
  ON public.deleted_reported_accounts (identity_hash) WHERE identity_hash IS NOT NULL;

COMMENT ON TABLE public.deleted_reported_accounts IS
  'Minimum identity of a deleted account that had reports against it: display name, role, keyed email hash. Kept until its last report is purged (12 months). Not readable through the API.';

-- 2. user_reports survives both deletions --------------------------------------
ALTER TABLE public.user_reports
  ALTER COLUMN reporter_id DROP NOT NULL,
  ALTER COLUMN target_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS target_deleted_at   timestamptz,
  ADD COLUMN IF NOT EXISTS reporter_deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS purge_after         timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_target_id   uuid REFERENCES public.deleted_reported_accounts(id) ON DELETE SET NULL;

ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_reporter_id_fkey;
ALTER TABLE public.user_reports
  ADD CONSTRAINT user_reports_reporter_id_fkey
  FOREIGN KEY (reporter_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_target_id_fkey;
ALTER TABLE public.user_reports
  ADD CONSTRAINT user_reports_target_id_fkey
  FOREIGN KEY (target_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_user_reports_purge_after
  ON public.user_reports (purge_after) WHERE purge_after IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_user_reports_deleted_target
  ON public.user_reports (deleted_target_id) WHERE deleted_target_id IS NOT NULL;

-- 3. The moment a profile goes: stamp, snapshot, unlink -------------------------
-- Fires on every deletion path (the in-app delete, an admin deleting the
-- account, a cascade from auth.users), because all of them delete this row.
CREATE OR REPLACE FUNCTION public.keep_reports_on_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_ref uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM user_reports WHERE target_id = OLD.id) THEN
    INSERT INTO deleted_reported_accounts (former_profile_id, display_name, role, deleted_at)
    VALUES (OLD.id, OLD.full_name, OLD.role, v_now)
    ON CONFLICT (former_profile_id) DO UPDATE
      SET display_name = EXCLUDED.display_name,
          role = EXCLUDED.role,
          deleted_at = EXCLUDED.deleted_at
    RETURNING id INTO v_ref;

    UPDATE user_reports
       SET deleted_target_id = v_ref,
           target_deleted_at = v_now,
           purge_after = COALESCE(purge_after, v_now + interval '12 months'),
           target_id = NULL
     WHERE target_id = OLD.id;

    UPDATE deleted_reported_accounts SET former_profile_id = NULL WHERE id = v_ref;
  ELSE
    -- Staged for a deletion, but the reports are gone meanwhile: keep nothing.
    DELETE FROM deleted_reported_accounts WHERE former_profile_id = OLD.id;
  END IF;

  -- Reports this person made: kept, without them.
  UPDATE user_reports
     SET reporter_id = NULL,
         reporter_deleted_at = v_now,
         purge_after = COALESCE(purge_after, v_now + interval '12 months')
   WHERE reporter_id = OLD.id;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.keep_reports_on_profile_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_keep_reports_on_profile_delete ON public.profiles;
CREATE TRIGGER trg_keep_reports_on_profile_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.keep_reports_on_profile_delete();

-- Net under the trigger: if a link is cut some other way (the foreign keys'
-- SET NULL, for an account that had no profile row), the period still starts.
CREATE OR REPLACE FUNCTION public.stamp_report_unlink()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
BEGIN
  IF OLD.reporter_id IS NOT NULL AND NEW.reporter_id IS NULL AND NEW.reporter_deleted_at IS NULL THEN
    NEW.reporter_deleted_at := v_now;
    NEW.purge_after := COALESCE(NEW.purge_after, v_now + interval '12 months');
  END IF;
  IF OLD.target_id IS NOT NULL AND NEW.target_id IS NULL AND NEW.target_deleted_at IS NULL THEN
    NEW.target_deleted_at := v_now;
    NEW.purge_after := COALESCE(NEW.purge_after, v_now + interval '12 months');
  END IF;
  RETURN NEW;
END;
$$;

-- Fired by the trigger only; nobody calls it.
REVOKE ALL ON FUNCTION public.stamp_report_unlink() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_stamp_report_unlink ON public.user_reports;
CREATE TRIGGER trg_stamp_report_unlink
  BEFORE UPDATE OF reporter_id, target_id ON public.user_reports
  FOR EACH ROW EXECUTE FUNCTION public.stamp_report_unlink();

-- 4. The keyed hash, staged by the server just before it deletes ----------------
-- Returns true when the account has reports against it, so the caller knows a
-- missing hash matters. Stores nothing when it has none.
CREATE OR REPLACE FUNCTION public.stage_deleted_account_identity(p_profile_id uuid, p_identity_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_profile_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM user_reports WHERE target_id = p_profile_id) THEN
    RETURN false;
  END IF;

  INSERT INTO deleted_reported_accounts (former_profile_id, identity_hash)
  VALUES (p_profile_id, NULLIF(btrim(p_identity_hash), ''))
  ON CONFLICT (former_profile_id) DO UPDATE
    SET identity_hash = COALESCE(EXCLUDED.identity_hash, deleted_reported_accounts.identity_hash),
        staged_at = timezone('utc', now());
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.stage_deleted_account_identity(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stage_deleted_account_identity(uuid, text) TO service_role;

-- 5. Purge at 12 months ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_expired_reports()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_reports integer;
  v_identities integer;
BEGIN
  -- Cron (claims-less) or an admin may run it; nothing else.
  IF NOT (
    public.is_platform_admin()
    OR COALESCE(current_setting('request.jwt.claims', true), '') = ''
  ) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  DELETE FROM user_reports WHERE purge_after IS NOT NULL AND purge_after <= v_now;
  GET DIAGNOSTICS v_reports = ROW_COUNT;

  DELETE FROM deleted_reported_accounts d
   WHERE (d.deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_reports r WHERE r.deleted_target_id = d.id))
      -- A hash staged for a deletion that never completed.
      OR (d.deleted_at IS NULL AND d.staged_at < v_now - interval '1 day');
  GET DIAGNOSTICS v_identities = ROW_COUNT;

  RETURN jsonb_build_object('reports_purged', v_reports, 'identities_purged', v_identities);
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_reports() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_expired_reports() TO authenticated, service_role;

DO $$
BEGIN
  PERFORM cron.unschedule('purge_expired_reports_daily');
EXCEPTION
  WHEN undefined_function THEN NULL;
  WHEN insufficient_privilege THEN RAISE NOTICE 'Insufficient privilege to unschedule; continuing';
  WHEN others THEN RAISE NOTICE 'No prior purge_expired_reports_daily schedule found';
END $$;
DO $$
BEGIN
  PERFORM cron.schedule('purge_expired_reports_daily', '17 3 * * *',
    $cron$SELECT public.purge_expired_reports();$cron$);
EXCEPTION
  WHEN undefined_function THEN RAISE NOTICE 'pg_cron not available; purge_expired_reports_daily not scheduled';
END $$;

-- 6. The admin list shows kept reports -------------------------------------------
-- New columns at the end; the return type changes, so the function is dropped
-- and its grants restated.
DROP FUNCTION IF EXISTS public.admin_get_reports(text, text, integer, integer);

CREATE FUNCTION public.admin_get_reports(
  p_status text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid, reporter_id uuid, reporter_name text, reporter_avatar text,
  target_id uuid, target_name text, target_avatar text, target_role text,
  content_type text, content_id uuid, reason text, category text, status text,
  reviewed_by uuid, reviewer_name text, reviewed_at timestamptz, created_at timestamptz,
  total_count bigint,
  target_deleted_at timestamptz, reporter_deleted_at timestamptz, purge_after timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total BIGINT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT count(*) INTO v_total
  FROM public.user_reports ur
  WHERE (p_status IS NULL OR ur.status = p_status)
    AND (p_category IS NULL OR ur.category = p_category);

  RETURN QUERY
  SELECT
    r.id,
    r.reporter_id,
    rp.full_name AS reporter_name,
    rp.avatar_url AS reporter_avatar,
    r.target_id,
    COALESCE(tp.full_name, d.display_name) AS target_name,
    tp.avatar_url AS target_avatar,
    COALESCE(tp.role, d.role) AS target_role,
    r.content_type,
    r.content_id,
    r.reason,
    r.category,
    r.status,
    r.reviewed_by,
    rv.full_name AS reviewer_name,
    r.reviewed_at,
    r.created_at,
    v_total AS total_count,
    r.target_deleted_at,
    r.reporter_deleted_at,
    r.purge_after
  FROM public.user_reports r
  LEFT JOIN public.profiles rp ON rp.id = r.reporter_id
  LEFT JOIN public.profiles tp ON tp.id = r.target_id
  LEFT JOIN public.profiles rv ON rv.id = r.reviewed_by
  LEFT JOIN public.deleted_reported_accounts d ON d.id = r.deleted_target_id
  WHERE (p_status IS NULL OR r.status = p_status)
    AND (p_category IS NULL OR r.category = p_category)
  ORDER BY
    CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
    r.created_at DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_reports(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_reports(text, text, integer, integer) TO authenticated;

-- Self-checks ---------------------------------------------------------------------
DO $check$
DECLARE v text;
BEGIN
  SELECT confdeltype::text INTO v FROM pg_constraint WHERE conname = 'user_reports_target_id_fkey';
  IF v <> 'n' THEN RAISE EXCEPTION 'user_reports.target_id is not ON DELETE SET NULL (%)', v; END IF;
  SELECT confdeltype::text INTO v FROM pg_constraint WHERE conname = 'user_reports_reporter_id_fkey';
  IF v <> 'n' THEN RAISE EXCEPTION 'user_reports.reporter_id is not ON DELETE SET NULL (%)', v; END IF;
  IF has_table_privilege('authenticated', 'public.deleted_reported_accounts', 'SELECT')
     OR has_table_privilege('anon', 'public.deleted_reported_accounts', 'SELECT') THEN
    RAISE EXCEPTION 'deleted_reported_accounts is readable through the API';
  END IF;
END
$check$;
