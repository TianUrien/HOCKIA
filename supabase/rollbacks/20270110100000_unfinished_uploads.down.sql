-- Undoes 20270110100000_unfinished_uploads.sql. Deploy the earlier
-- storage-cleanup first: the new one only reports an error without these.
-- The rows already removed do not come back, and the counts are deleted.
DROP FUNCTION IF EXISTS public.remove_unfinished_upload(uuid);
DROP FUNCTION IF EXISTS public.unfinished_uploads_due(integer);
DROP FUNCTION IF EXISTS public.upload_never_arrived(public.player_videos);
DROP TABLE IF EXISTS public.unfinished_uploads;
