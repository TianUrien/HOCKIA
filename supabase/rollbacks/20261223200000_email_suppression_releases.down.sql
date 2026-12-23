-- Rollback for 20261223200000_email_suppression_releases.sql
--
-- Order matters: first deploy the previous version of every function that
-- sends tracked email (they read this table), then run this. Dropping the
-- table with the new functions still live is safe too: a failed release
-- lookup leaves the address suppressed.
--
-- Effect: every released address is suppressed again, because its old bounces
-- are still in email_sends.
DROP TABLE IF EXISTS public.email_suppression_releases;
