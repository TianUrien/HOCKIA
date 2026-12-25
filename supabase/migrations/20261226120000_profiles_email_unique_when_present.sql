-- A member without an email can create a profile.
--
-- Apple can sign a person in without giving an email. The apps then send '' to
-- create_profile_for_new_user, and the unique index on lower(email) counted ''
-- as an address: the first such member got in (2026-12-22), the next one got
-- "duplicate key" on every try (2026-12-25, Sentry JAVASCRIPT-REACT-GB and -DE).
--
-- Real addresses stay unique, in any letter case. No app update is needed.
-- '' and not NULL: the column is NOT NULL and the installed apps read a string.
SET search_path = public;

DROP INDEX IF EXISTS public.profiles_email_unique;
CREATE UNIQUE INDEX profiles_email_unique ON public.profiles (lower(email)) WHERE btrim(email) <> '';
