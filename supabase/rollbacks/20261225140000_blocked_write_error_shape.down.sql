-- Rollback for 20261225140000_blocked_write_error_shape.sql: the function as
-- 20261225130000 wrote it (writes are still refused, with PGRST121).
CREATE OR REPLACE FUNCTION public.refuse_blocked_account_writes()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_method text := current_setting('request.method', true);
BEGIN
  IF v_method IS NULL OR v_method IN ('GET', 'HEAD', 'OPTIONS') THEN
    RETURN;
  END IF;
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  IF public.current_account_is_blocked() THEN
    RAISE SQLSTATE 'PGRST' USING
      message = json_build_object(
        'code', 'account_blocked',
        'message', 'This account is blocked.')::text,
      detail = json_build_object('status', 403)::text;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_blocked_account_writes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refuse_blocked_account_writes() TO anon, authenticated, service_role;
