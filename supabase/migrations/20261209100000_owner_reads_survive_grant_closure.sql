-- Make the owner and Community read paths independent of the column grants
-- on profiles.date_of_birth and profiles.email, so those grants can be
-- revoked later (docs/engineering/security.md section 3.2).
--
-- Found 2026-12-09 by applying the closing revoke on staging: every signed-in
-- member lost their own profile (42501), the same failure as the 2026-07-07
-- incident. Three things depended on the grants:
--
-- 1. profiles_self. 20260827093000 switched it to security_invoker on the
--    grounds that every column it exposes is column-granted to
--    `authenticated`. That holds only while the temporary re-grant from
--    20260707230000 is in place. The view is the one sanctioned owner read of
--    date_of_birth and email, so it has to run as its owner again. It stays
--    a security_barrier view, filtered to auth.uid(), SELECT-only for
--    `authenticated` and not granted to `anon`. The Supabase advisor will
--    flag it as a SECURITY DEFINER view; that is accepted and documented.
--
-- 2. get_top_community_members. 20260707190000 made it SECURITY DEFINER
--    because its age predicates read date_of_birth. A later CREATE OR REPLACE
--    (20261011140100) dropped the attribute without meaning to. Restored
--    here. The function already applies the onboarded, hidden, uncontactable,
--    test-account and block filters itself, so running as definer exposes no
--    additional rows.
--
-- 3. profiles_pending_country_review. An unused view that selects account
--    emails and had picked up grants to `anon` and `authenticated` again.
--    Nothing in the client or the edge functions reads it; service_role
--    keeps access.
--
-- This migration changes no grant on public.profiles. It is safe to ship
-- before the revoke and has no effect on current clients.
--
-- Rollback: supabase/rollbacks/20261209100000_owner_reads_survive_grant_closure.down.sql
-- Probe: supabase/tests/security/owner_reads_survive_grant_closure.probe.sql

ALTER VIEW public.profiles_self SET (security_invoker = false);

ALTER FUNCTION public.get_top_community_members(text, integer, text, boolean)
  SECURITY DEFINER;

REVOKE ALL ON public.profiles_pending_country_review FROM PUBLIC, anon, authenticated;
