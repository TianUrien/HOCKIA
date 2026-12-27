-- Back to deleting what is older than 90 days.
DO $$
BEGIN
  PERFORM cron.schedule('prune_hockia_ai_chats_daily', '5 4 * * *',
    $cron$SELECT public.prune_hockia_ai_chats(90);$cron$);
END $$;
