-- Fault 83 (founder approved 2026-12-25): the photo a club puts first is the
-- first one everywhere.
--
-- The owner's photo screen and the desktop gallery list a club's photos from
-- the highest order_index down, and call the first one the cover. This function
-- (Community's preview, Home's role cards) read them the other way round, so
-- members saw the club's oldest photos. People's photos were already right.
-- The club profile's own query changes with it (useClubProfileScrollData).
--
-- Invoker rights as before: the photo tables' row rules still hide the photos
-- of hidden profiles. Only the club order changes.
CREATE OR REPLACE FUNCTION public.get_member_photos(p_profile_ids uuid[], p_per_member integer DEFAULT 5)
RETURNS TABLE(profile_id uuid, url text, ord integer)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH ids AS (
    SELECT DISTINCT unnest(p_profile_ids[1:60]) AS id
  ),
  lim AS (
    SELECT LEAST(GREATEST(COALESCE(p_per_member, 5), 1), 5) AS n
  ),
  g AS (
    SELECT gp.user_id AS profile_id, gp.photo_url AS url,
           row_number() OVER (PARTITION BY gp.user_id
                              ORDER BY gp.order_index DESC NULLS LAST, gp.created_at DESC) AS rn
      FROM public.gallery_photos gp
      JOIN ids ON ids.id = gp.user_id
     WHERE gp.photo_url IS NOT NULL
  ),
  c AS (
    SELECT cm.club_id AS profile_id, cm.file_url AS url,
           row_number() OVER (PARTITION BY cm.club_id
                              ORDER BY cm.is_featured DESC NULLS LAST, cm.order_index DESC NULLS LAST, cm.created_at DESC) AS rn
      FROM public.club_media cm
      JOIN ids ON ids.id = cm.club_id
     WHERE cm.file_url IS NOT NULL
  )
  SELECT x.profile_id, x.url, x.rn::integer AS ord
    FROM (SELECT * FROM g UNION ALL SELECT * FROM c) x, lim
   WHERE x.rn <= lim.n
   ORDER BY x.profile_id, x.rn;
$$;

-- "The third photo of the club" must be the third one the profile shows
-- (Hold one file, 20261227100000).
CREATE OR REPLACE FUNCTION public.file_hold_profile_items(p_profile_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH items(subject, id, uploaded, pos) AS (
    SELECT 'profile_photo', p.id, (SELECT o.created_at FROM storage.objects o WHERE o.bucket_id = 'avatars' AND o.name = extract_storage_path(p.avatar_url, 'avatars')), 1::bigint
      FROM profiles p WHERE p.id = p_profile_id AND p.avatar_url IS NOT NULL
    UNION ALL
    SELECT 'gallery_photo', g.id, g.created_at, row_number() OVER (ORDER BY g.order_index DESC, g.created_at DESC) FROM gallery_photos g WHERE g.user_id = p_profile_id
    UNION ALL
    SELECT 'club_photo', m.id, m.created_at, row_number() OVER (ORDER BY m.is_featured DESC, m.order_index DESC, m.created_at DESC) FROM club_media m WHERE m.club_id = p_profile_id
    UNION ALL
    SELECT 'journey_photo', x.id, x.created_at, row_number() OVER (ORDER BY x.start_date DESC NULLS LAST, x.created_at DESC)
      FROM (SELECT c.id, c.created_at, c.start_date FROM career_history c WHERE c.user_id = p_profile_id AND c.image_url IS NOT NULL
            UNION ALL
            SELECT a.id, a.created_at, a.start_date FROM umpire_appointments a WHERE a.user_id = p_profile_id AND a.image_url IS NOT NULL) x
    UNION ALL
    SELECT 'video', v.id, v.created_at, row_number() OVER (ORDER BY v.display_order DESC, v.created_at DESC) FROM player_videos v WHERE v.user_id = p_profile_id AND v.cf_uid IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', subject, 'position', pos, 'uploaded', uploaded, 'subject_id', id) ORDER BY subject, pos), '[]'::jsonb) FROM items
$$;
REVOKE ALL ON FUNCTION public.file_hold_profile_items(uuid) FROM PUBLIC, anon, authenticated;
