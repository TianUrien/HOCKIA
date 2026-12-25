-- A blocked account's write is refused with a clean 403.
--
-- 20261225130000 refuses those writes, but the first real requests on staging
-- came back as "PGRST121 Could not parse JSON in the RAISE SQLSTATE 'PGRST'
-- error": refused, yet with the wrong status and no usable code. PostgREST
-- needs the `headers` key in the error's detail (and reads `details` and
-- `hint` from its message). The rolled-back proof could not see this: it
-- called the function in SQL, where no PostgREST parses the error.
--
-- Same rule, same grants; only the shape of the error changes.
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
        'message', 'This account is blocked.',
        'details', 'Writes from a blocked account are refused.',
        'hint', 'Write to team@inhockia.com')::text,
      detail = json_build_object(
        'status', 403,
        'headers', json_build_object())::text;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_blocked_account_writes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refuse_blocked_account_writes() TO anon, authenticated, service_role;
