-- Deploy the previous email functions first: without this function their check
-- cannot answer, and a check that fails lets the email go.
SET search_path = public;
DROP FUNCTION IF EXISTS public.email_stopped_addresses(text[]);
DROP INDEX IF EXISTS public.idx_email_sends_recipient_lower;
