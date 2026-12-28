-- A video whose file never arrived stays as "Processing" for ever. Upload links
-- last six hours at most (_shared/stream-upload-plan.ts; until 2026-12-28 they
-- lasted a day), so two days after it was started nothing can arrive any more.
-- The nightly job (storage-cleanup, `uploads`) asks Cloudflare first: only a
-- video Cloudflare is still waiting for, or no longer knows, is removed.
-- Never a row in any other state.

-- How many never arrived, per day they were started and kind. No person, no
-- video: with the rows still waiting it gives the count of any day.
CREATE TABLE IF NOT EXISTS public.unfinished_uploads (
  day date NOT NULL,
  kind text NOT NULL,
  uploads integer NOT NULL DEFAULT 0 CHECK (uploads >= 0),
  PRIMARY KEY (day, kind)
);
ALTER TABLE public.unfinished_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.unfinished_uploads FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.unfinished_uploads TO service_role;
COMMENT ON TABLE public.unfinished_uploads IS 'Videos removed because their file never arrived, per day started (UTC) and kind. Counts only.';

-- The one rule, for the list and for the removal. A report or a hold keeps it.
CREATE OR REPLACE FUNCTION public.upload_never_arrived(p_video public.player_videos)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_video.status = 'pending_upload'
     AND p_video.created_at < now() - interval '48 hours'
     AND p_video.playback_id IS NULL
     AND NOT video_has_open_report(p_video.id, interval '7 days')
     AND NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.active AND f.stream_uid = p_video.cf_uid)
     AND NOT EXISTS (SELECT 1 FROM user_posts up WHERE up.deleted_at IS NULL AND up.images @> jsonb_build_array(jsonb_build_object('video_id', p_video.id::text)))
$$;
REVOKE ALL ON FUNCTION public.upload_never_arrived(public.player_videos) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.unfinished_uploads_due(p_limit integer DEFAULT 50)
RETURNS TABLE (video_id uuid, stream_uid text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.id, v.cf_uid
    FROM player_videos v
   WHERE v.status = 'pending_upload' AND v.created_at < now() - interval '48 hours' AND upload_never_arrived(v)
   -- At random: the ones that have to stay must not fill the list every night.
   ORDER BY random()
   LIMIT least(greatest(coalesce(p_limit, 50), 0), 200)
$$;
REVOKE ALL ON FUNCTION public.unfinished_uploads_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unfinished_uploads_due(integer) TO service_role;

-- After Cloudflare said it has nothing. False: the row changed meanwhile and stays.
CREATE OR REPLACE FUNCTION public.remove_unfinished_upload(p_video_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day date;
  v_kind text;
BEGIN
  DELETE FROM player_videos v WHERE v.id = p_video_id AND upload_never_arrived(v)
  RETURNING (v.created_at AT TIME ZONE 'utc')::date, v.kind INTO v_day, v_kind;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO unfinished_uploads AS u (day, kind, uploads) VALUES (v_day, v_kind, 1)
  ON CONFLICT (day, kind) DO UPDATE SET uploads = u.uploads + 1;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.remove_unfinished_upload(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_unfinished_upload(uuid) TO service_role;
