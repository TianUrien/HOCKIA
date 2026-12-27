-- Hockia AI conversations: delete before they are 90 days old
--
-- The Privacy Policy says a conversation is kept for up to 90 days from its
-- last message. The daily job deleted what was older than 90 days, and it runs
-- once a day, so a conversation could live up to 24 hours past the promise.
-- The job now deletes at 89 days: with one run a day nothing passes 90.
--
-- Only the schedule's argument changes. The function, its grants and its
-- default stay as they are. cron.schedule with an existing job name replaces
-- that job's command.
DO $$
BEGIN
  PERFORM cron.schedule('prune_hockia_ai_chats_daily', '5 4 * * *',
    $cron$SELECT public.prune_hockia_ai_chats(89);$cron$);
END $$;
