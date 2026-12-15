-- Club search: find a club however its name is spelled.
--
-- Brief: a member searched "Rot-Weiss Köln" and got nothing, because the
-- directory has the club as "RW Köln" and the search compared the text
-- literally (founder-approved fix, 2026-12-15). The three club searches now
-- also ignore accents, hyphens and punctuation, read ß as ss and ae/oe/ue as
-- a/o/u, and treat RW, SW, BW and GW as the German colour names.
-- Nothing stored changes: names, club_name_normalized and the dedupe keys stay.
--
-- Bodies copied from the newest definitions (same as the live ones):
--   search_world_clubs        20260926130000_club_v2_fixes.sql
--   search_clubs_for_transfer 202602190600_world_club_avatar_priority.sql
--   search_content            20260707160000_age_gate_rpc_predicates.sql (clubs branch only)
-- Grants on those three are kept by CREATE OR REPLACE.
--
-- Probe: supabase/tests/security/club_search_spelling.probe.sql
-- Rollback: supabase/rollbacks/20261215210000_club_search_spelling.down.sql

-- 1. Spelling key: case, accents, German digraphs and punctuation removed.
--    "Rot-Weiß Köln", "rot weiss koeln" and "Rot Weiss Koln" give "rot weiss koln".
CREATE OR REPLACE FUNCTION public._club_search_fold(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $function$
  SELECT trim(regexp_replace(
           regexp_replace(
             replace(replace(replace(replace(replace(replace(replace(replace(
               regexp_replace(normalize(lower(COALESCE(p_text, '')), NFD), U&'[\0300-\036F]', '', 'g'),
               'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe'), 'ø', 'o'), 'ł', 'l'),
               'ae', 'a'), 'oe', 'o'), 'ue', 'u'),
             U&'[.''`\00B4\2018\2019]', '', 'g'),
           '[[:space:][:punct:]]+', ' ', 'g'));
$function$;

-- 2. The usual short form of German club colours, on a folded name:
--    Rot-Weiss = RW, Schwarz-Weiss = SW, Blau-Weiss = BW, Grün-Weiss = GW.
CREATE OR REPLACE FUNCTION public._club_search_short(p_fold text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $function$
  SELECT regexp_replace(regexp_replace(regexp_replace(regexp_replace(COALESCE(p_fold, ''),
           '\mrot ?weiss\M', 'rw', 'g'), '\mschwarz ?weiss\M', 'sw', 'g'),
           '\mblau ?weiss\M', 'bw', 'g'), '\mgrun ?weiss\M', 'gw', 'g');
$function$;

-- 3. 0 = the name starts with the query, 1 = it contains it, NULL = no match.
--    The literal comparison comes first, so every club found before is still found.
CREATE OR REPLACE FUNCTION public._club_search_rank(p_name text, p_query text, p_fold text, p_short text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $function$
DECLARE
  v_fold text;
  v_short text;
BEGIN
  IF p_name LIKE p_query || '%' THEN RETURN 0; END IF;
  IF char_length(p_fold) >= 2 THEN
    v_fold := public._club_search_fold(p_name);
    v_short := public._club_search_short(v_fold);
    IF starts_with(v_fold, p_fold) OR starts_with(v_short, p_short) THEN RETURN 0; END IF;
    -- The short form only matches from the start of a word ("rw" is not "Norwich").
    IF strpos(v_fold, p_fold) > 0 OR strpos(' ' || v_short, ' ' || p_short) > 0 THEN RETURN 1; END IF;
  END IF;
  IF p_name LIKE '%' || p_query || '%' THEN RETURN 1; END IF;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public._club_search_fold(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._club_search_short(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._club_search_rank(text, text, text, text) FROM PUBLIC, anon, authenticated;

-- 4. The three searches.
CREATE OR REPLACE FUNCTION public.search_world_clubs(
  p_query text,
  p_limit integer DEFAULT 15,
  p_country_id integer DEFAULT NULL
)
RETURNS TABLE(
  id uuid, club_name text, club_name_normalized text, avatar_url text,
  country_id integer, country_name text, country_code text, flag_emoji text,
  province_id integer, province_name text, province_slug text,
  men_league_id integer, women_league_id integer,
  men_league_name text, women_league_name text,
  men_league_tier integer, women_league_tier integer,
  is_claimed boolean
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_normalized TEXT;
  v_fold TEXT;
  v_short TEXT;
BEGIN
  v_normalized := lower(trim(p_query));
  v_fold := public._club_search_fold(v_normalized);
  v_short := public._club_search_short(v_fold);

  -- Require at least 2 characters
  IF length(v_normalized) < 2 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    wc.id,
    wc.club_name,
    wc.club_name_normalized,
    wc.avatar_url,
    wc.country_id,
    c.name AS country_name,
    c.code::TEXT AS country_code,
    c.flag_emoji,
    wc.province_id,
    wp.name AS province_name,
    wp.slug AS province_slug,
    wc.men_league_id,
    wc.women_league_id,
    ml.name AS men_league_name,
    wl.name AS women_league_name,
    ml.tier AS men_league_tier,
    wl.tier AS women_league_tier,
    wc.is_claimed
  FROM world_clubs wc
  JOIN countries c ON c.id = wc.country_id
  LEFT JOIN world_provinces wp ON wp.id = wc.province_id
  LEFT JOIN world_leagues ml ON ml.id = wc.men_league_id
  LEFT JOIN world_leagues wl ON wl.id = wc.women_league_id
  WHERE (p_country_id IS NULL OR wc.country_id = p_country_id)
    AND public._club_search_rank(wc.club_name_normalized, v_normalized, v_fold, v_short) IS NOT NULL
  ORDER BY
    -- Prefix matches come first
    public._club_search_rank(wc.club_name_normalized, v_normalized, v_fold, v_short),
    wc.club_name ASC
  LIMIT p_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_clubs_for_transfer(
  p_query TEXT,
  p_limit INT DEFAULT 10
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_results JSONB;
  v_normalized TEXT;
  v_fold TEXT;
  v_short TEXT;
BEGIN
  v_normalized := lower(trim(p_query));
  v_fold := public._club_search_fold(v_normalized);
  v_short := public._club_search_short(v_fold);

  IF char_length(v_normalized) < 2 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(row_data ORDER BY rank, club_name), '[]'::jsonb)
  INTO v_results
  FROM (
    SELECT
      jsonb_build_object(
        'id', wc.id,
        'name', wc.club_name,
        'country_id', wc.country_id,
        'country_code', c.code,
        'country_name', c.name,
        'flag_emoji', c.flag_emoji,
        'avatar_url', COALESCE(p.avatar_url, wc.avatar_url),
        'is_claimed', wc.is_claimed,
        'claimed_profile_id', wc.claimed_profile_id
      ) AS row_data,
      public._club_search_rank(wc.club_name_normalized, v_normalized, v_fold, v_short) AS rank,
      wc.club_name
    FROM world_clubs wc
    JOIN countries c ON c.id = wc.country_id
    LEFT JOIN profiles p ON p.id = wc.claimed_profile_id
    WHERE public._club_search_rank(wc.club_name_normalized, v_normalized, v_fold, v_short) IS NOT NULL
    ORDER BY rank, wc.club_name
    LIMIT p_limit
  ) sub;

  RETURN v_results;
END;
$$;

CREATE OR REPLACE FUNCTION public.search_content(p_query text, p_type text DEFAULT NULL::text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_is_test BOOLEAN;
  v_tsquery tsquery;
  v_results JSONB := '[]'::jsonb;
  v_post_results JSONB; v_people_results JSONB; v_club_results JSONB; v_brand_results JSONB; v_opportunity_results JSONB;
  v_post_count BIGINT := 0; v_people_count BIGINT := 0; v_club_count BIGINT := 0; v_brand_count BIGINT := 0; v_opportunity_count BIGINT := 0;
  v_normalized TEXT; v_sanitized TEXT;
  v_club_fold TEXT; v_club_short TEXT;
BEGIN
  IF v_user_id IS NULL THEN RETURN jsonb_build_object('success', false, 'error', 'Not authenticated'); END IF;
  v_normalized := trim(p_query);
  IF char_length(v_normalized) < 2 THEN
    RETURN jsonb_build_object('results','[]'::jsonb,'total',0,'type_counts',jsonb_build_object('posts',0,'people',0,'clubs',0,'brands',0,'opportunities',0));
  END IF;
  SELECT is_staging_env() OR COALESCE(is_test_account, false) INTO v_is_test FROM profiles WHERE id = v_user_id;
  v_sanitized := regexp_replace(regexp_replace(v_normalized, '[^a-zA-Z0-9\s]', ' ', 'g'), '\s+', ' ', 'g');
  v_sanitized := trim(v_sanitized);
  IF char_length(v_sanitized) < 1 THEN
    RETURN jsonb_build_object('results','[]'::jsonb,'total',0,'type_counts',jsonb_build_object('posts',0,'people',0,'clubs',0,'brands',0,'opportunities',0));
  END IF;
  BEGIN v_tsquery := to_tsquery('english', regexp_replace(v_sanitized, '\s+', ':* & ', 'g') || ':*'); EXCEPTION WHEN OTHERS THEN v_tsquery := plainto_tsquery('english', v_normalized); END;

  IF p_type IS NULL OR p_type = 'posts' THEN
    SELECT COUNT(*) INTO v_post_count FROM user_posts up JOIN profiles p ON p.id = up.author_id
    WHERE up.deleted_at IS NULL AND up.search_vector @@ v_tsquery
      AND (v_is_test OR p.is_test_account IS NULL OR p.is_test_account = false)
      -- age-gate: posts by hidden (banned/frozen) authors vanish
      AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
      AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = v_user_id AND ub.blocked_id = up.author_id) OR (ub.blocker_id = up.author_id AND ub.blocked_id = v_user_id));
    SELECT COALESCE(jsonb_agg(row_data ORDER BY rank DESC), '[]'::jsonb) INTO v_post_results FROM (
      SELECT jsonb_build_object('result_type','post','post_id',up.id,'content',up.content,'images',up.images,'author_id',up.author_id,'author_name',COALESCE(b.name,p.full_name),'author_avatar',COALESCE(b.logo_url,p.avatar_url),'author_role',p.role,'like_count',up.like_count,'comment_count',up.comment_count,'post_type',COALESCE(up.post_type,'text'),'created_at',up.created_at) AS row_data, ts_rank(up.search_vector, v_tsquery) AS rank
      FROM user_posts up JOIN profiles p ON p.id = up.author_id LEFT JOIN brands b ON b.profile_id = p.id
      WHERE up.deleted_at IS NULL AND up.search_vector @@ v_tsquery
        AND (v_is_test OR p.is_test_account IS NULL OR p.is_test_account = false)
        -- age-gate: posts by hidden (banned/frozen) authors vanish
        AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
        AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = v_user_id AND ub.blocked_id = up.author_id) OR (ub.blocker_id = up.author_id AND ub.blocked_id = v_user_id))
      ORDER BY rank DESC, up.created_at DESC
      LIMIT CASE WHEN p_type = 'posts' THEN p_limit ELSE 5 END OFFSET CASE WHEN p_type = 'posts' THEN p_offset ELSE 0 END
    ) sub;
  END IF;

  IF p_type IS NULL OR p_type = 'people' THEN
    SELECT COUNT(*) INTO v_people_count FROM profiles p
    WHERE p.onboarding_completed = true AND (p.search_vector @@ v_tsquery OR p.full_name ILIKE '%' || v_normalized || '%')
      AND (v_is_test OR p.is_test_account IS NULL OR p.is_test_account = false)
      -- age-gate: hidden profiles vanish (also this branch's first is_blocked filter)
      AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
      AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = v_user_id AND ub.blocked_id = p.id) OR (ub.blocker_id = p.id AND ub.blocked_id = v_user_id));
    SELECT COALESCE(jsonb_agg(row_data ORDER BY rank DESC), '[]'::jsonb) INTO v_people_results FROM (
      SELECT jsonb_build_object('result_type','person','profile_id',p.id,'full_name',COALESCE(b.name,p.full_name),'avatar_url',COALESCE(b.logo_url,p.avatar_url),'role',p.role,'bio',COALESCE(p.bio,p.club_bio),'position',p.position,'base_location',p.base_location,'current_club',p.current_club) AS row_data, ts_rank(p.search_vector, v_tsquery) AS rank
      FROM profiles p LEFT JOIN brands b ON b.profile_id = p.id
      WHERE p.onboarding_completed = true AND (p.search_vector @@ v_tsquery OR p.full_name ILIKE '%' || v_normalized || '%')
        AND (v_is_test OR p.is_test_account IS NULL OR p.is_test_account = false)
        -- age-gate: hidden profiles vanish (also this branch's first is_blocked filter)
        AND NOT public.profile_is_hidden(p.is_blocked, p.frozen_minor_at)
        AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = v_user_id AND ub.blocked_id = p.id) OR (ub.blocker_id = p.id AND ub.blocked_id = v_user_id))
      ORDER BY rank DESC, p.full_name
      LIMIT CASE WHEN p_type = 'people' THEN p_limit ELSE 5 END OFFSET CASE WHEN p_type = 'people' THEN p_offset ELSE 0 END
    ) sub;
  END IF;

  IF p_type IS NULL OR p_type = 'clubs' THEN
    v_club_fold := public._club_search_fold(v_normalized);
    v_club_short := public._club_search_short(v_club_fold);
    SELECT COUNT(*) INTO v_club_count FROM world_clubs wc WHERE public._club_search_rank(wc.club_name_normalized, lower(v_normalized), v_club_fold, v_club_short) IS NOT NULL;
    SELECT COALESCE(jsonb_agg(row_data ORDER BY rank, club_name), '[]'::jsonb) INTO v_club_results FROM (
      SELECT jsonb_build_object('result_type','club','world_club_id',wc.id,'club_name',wc.club_name,'country_id',wc.country_id,'country_code',c.code,'country_name',c.name,'flag_emoji',c.flag_emoji,'avatar_url',p.avatar_url,'is_claimed',wc.is_claimed,'claimed_profile_id',wc.claimed_profile_id) AS row_data,
      public._club_search_rank(wc.club_name_normalized, lower(v_normalized), v_club_fold, v_club_short) AS rank, wc.club_name
      FROM world_clubs wc JOIN countries c ON c.id = wc.country_id LEFT JOIN profiles p ON p.id = wc.claimed_profile_id
      WHERE public._club_search_rank(wc.club_name_normalized, lower(v_normalized), v_club_fold, v_club_short) IS NOT NULL
      ORDER BY rank, wc.club_name
      LIMIT CASE WHEN p_type = 'clubs' THEN p_limit ELSE 5 END OFFSET CASE WHEN p_type = 'clubs' THEN p_offset ELSE 0 END
    ) sub;
  END IF;

  IF p_type IS NULL OR p_type = 'brands' THEN
    SELECT COUNT(*) INTO v_brand_count FROM brands b WHERE b.deleted_at IS NULL AND (b.search_vector @@ v_tsquery OR lower(b.name) LIKE '%' || lower(v_normalized) || '%');
    SELECT COALESCE(jsonb_agg(row_data ORDER BY rank, brand_name), '[]'::jsonb) INTO v_brand_results FROM (
      SELECT jsonb_build_object('result_type','brand','brand_id',b.id,'brand_slug',b.slug,'brand_name',b.name,'brand_logo_url',b.logo_url,'brand_category',b.category,'brand_is_verified',COALESCE(p.is_verified,false),'brand_bio',b.bio) AS row_data,
      CASE WHEN lower(b.name) LIKE lower(v_normalized) || '%' THEN 0 ELSE 1 END AS rank, b.name AS brand_name
      FROM brands b LEFT JOIN profiles p ON p.id = b.profile_id
      WHERE b.deleted_at IS NULL AND (b.search_vector @@ v_tsquery OR lower(b.name) LIKE '%' || lower(v_normalized) || '%')
      ORDER BY rank, b.name
      LIMIT CASE WHEN p_type = 'brands' THEN p_limit ELSE 5 END OFFSET CASE WHEN p_type = 'brands' THEN p_offset ELSE 0 END
    ) sub;
  END IF;

  IF p_type IS NULL OR p_type = 'opportunities' THEN
    SELECT COUNT(*) INTO v_opportunity_count FROM opportunities o JOIN profiles cp ON cp.id = o.club_id
    WHERE o.status = 'open' AND o.search_vector @@ v_tsquery AND (v_is_test OR cp.is_test_account IS NULL OR cp.is_test_account = false)
      -- age-gate: listings by hidden (banned) publishers vanish
      AND NOT public.profile_is_hidden(cp.is_blocked, cp.frozen_minor_at);
    SELECT COALESCE(jsonb_agg(row_data ORDER BY rank DESC), '[]'::jsonb) INTO v_opportunity_results FROM (
      SELECT jsonb_build_object('result_type','opportunity','opportunity_id',o.id,'title',o.title,'opportunity_type',o.opportunity_type,'position',o.position,'location_city',o.location_city,'location_country',o.location_country,'club_name',COALESCE(cp.full_name,o.organization_name,'Unknown Club'),'club_avatar_url',cp.avatar_url,'published_at',o.published_at) AS row_data, ts_rank(o.search_vector, v_tsquery) AS rank
      FROM opportunities o JOIN profiles cp ON cp.id = o.club_id
      WHERE o.status = 'open' AND o.search_vector @@ v_tsquery AND (v_is_test OR cp.is_test_account IS NULL OR cp.is_test_account = false)
        -- age-gate: listings by hidden (banned) publishers vanish
        AND NOT public.profile_is_hidden(cp.is_blocked, cp.frozen_minor_at)
      ORDER BY rank DESC, o.published_at DESC NULLS LAST
      LIMIT CASE WHEN p_type = 'opportunities' THEN p_limit ELSE 5 END OFFSET CASE WHEN p_type = 'opportunities' THEN p_offset ELSE 0 END
    ) sub;
  END IF;

  IF p_type = 'posts' THEN v_results := COALESCE(v_post_results, '[]'::jsonb);
  ELSIF p_type = 'people' THEN v_results := COALESCE(v_people_results, '[]'::jsonb);
  ELSIF p_type = 'clubs' THEN v_results := COALESCE(v_club_results, '[]'::jsonb);
  ELSIF p_type = 'brands' THEN v_results := COALESCE(v_brand_results, '[]'::jsonb);
  ELSIF p_type = 'opportunities' THEN v_results := COALESCE(v_opportunity_results, '[]'::jsonb);
  ELSE v_results := COALESCE(v_post_results, '[]'::jsonb) || COALESCE(v_people_results, '[]'::jsonb) || COALESCE(v_club_results, '[]'::jsonb) || COALESCE(v_brand_results, '[]'::jsonb) || COALESCE(v_opportunity_results, '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object('results', v_results, 'total', v_post_count + v_people_count + v_club_count + v_brand_count + v_opportunity_count, 'type_counts', jsonb_build_object('posts',v_post_count,'people',v_people_count,'clubs',v_club_count,'brands',v_brand_count,'opportunities',v_opportunity_count));
END;
$function$;
