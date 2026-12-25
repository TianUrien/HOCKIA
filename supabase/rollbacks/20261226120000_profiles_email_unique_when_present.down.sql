-- Back to one member at most without an email. Fails, and changes nothing, while
-- two or more exist: that is the state this index cannot hold.
BEGIN;
DROP INDEX IF EXISTS public.profiles_email_unique;
CREATE UNIQUE INDEX profiles_email_unique ON public.profiles (lower(email));
COMMIT;
