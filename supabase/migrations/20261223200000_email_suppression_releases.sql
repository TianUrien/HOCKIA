-- One-time release of an address from the bounce suppression.
--
-- email_sends keeps every bounce, and the sender leaves out any address with
-- one. That is right for a dead mailbox and wrong when the bounce was ours:
-- until the sending domain was registered with Apple, every email to a
-- "Hide My Email" relay address bounced, and those members now get no Hockia
-- email at all.
--
-- A row here says: bounces of sends made up to released_at no longer count
-- for this address. released_at is the moment the cause was fixed (for Apple,
-- the registration of the sender), chosen by whoever inserts the row: it has
-- no default on purpose. A send made after the fix that still bounces is the
-- proof the fix did not work, and must keep suppressing. created_at records
-- when the release was made. The history in email_sends is not touched, so the admin's
-- bounce numbers stay exact. A send made after the release that bounces
-- suppresses the address again, with no further step. Complaints and
-- unsubscribes are never released (the functions' suppression.ts holds the
-- rule).
--
-- One row per address and no second chance: the primary key refuses a second
-- row, and no role may update or delete one. The only way a row leaves is with
-- its member: it belongs to a profile and goes when the account is deleted, so
-- no address outlives its owner here.
SET search_path = public;

CREATE TABLE IF NOT EXISTS public.email_suppression_releases (
  email       text PRIMARY KEY CHECK (email = lower(email) AND email <> ''),
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  released_at timestamptz NOT NULL,
  reason      text NOT NULL CHECK (length(trim(reason)) > 0),
  created_at  timestamptz NOT NULL DEFAULT timezone('utc', now())
);

COMMENT ON TABLE public.email_suppression_releases IS
  'One-time release of an address from bounce suppression. Bounces of sends made up to released_at (the moment the cause was fixed, chosen at insert) stop counting; later bounces suppress again. Insert only, by the service role, on the founder''s approval. Rows go with the member''s account.';

-- The cascade from profiles looks rows up by profile.
CREATE INDEX IF NOT EXISTS email_suppression_releases_profile_idx
  ON public.email_suppression_releases (profile_id);

ALTER TABLE public.email_suppression_releases ENABLE ROW LEVEL SECURITY;
-- No policies: members and visitors cannot read or write it.
REVOKE ALL ON public.email_suppression_releases FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.email_suppression_releases TO service_role;
