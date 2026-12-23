-- Slice 1 of "fewer, better notifications" (founder 2026-12-23):
-- a new player opening reaches the players it fits, not every player.
--
-- One rule, read by both the in-app/push trigger and the email function
-- (notify-vacancy), so the two can never differ:
--   'match'      main or second position fits: Activity row, push and email.
--   'same_team'  same team, another outfield position: Activity row only.
--   NULL         nobody else.
-- Missing data never excludes. Coach openings are unchanged: every coach.
--
-- Rollback: supabase/rollbacks/20261223150000_opportunity_audience.down.sql

CREATE OR REPLACE FUNCTION public.opportunity_audience_tier(
  p_opp_type text,
  p_opp_position text,
  p_opp_gender text,
  p_eu_required boolean,
  p_gender text,
  p_playing_category text,
  p_position text,
  p_secondary_position text,
  p_nat1 integer,
  p_nat2 integer
) RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  WITH v AS (
    SELECT
      lower(trim(coalesce(p_opp_position, ''))) AS opos,
      lower(trim(coalesce(p_opp_gender, '')))   AS ogen,
      -- Gender wins when it is known, so this agrees with
      -- check_application_eligibility. Without it, the team the member plays
      -- in says it: adult_women and girls, adult_men and boys. Mixed or
      -- nothing stays unknown, and unknown never excludes.
      CASE
        WHEN lower(trim(coalesce(p_gender, ''))) <> '' THEN lower(trim(p_gender))
        WHEN lower(trim(coalesce(p_playing_category, ''))) IN ('adult_women', 'girls') THEN 'women'
        WHEN lower(trim(coalesce(p_playing_category, ''))) IN ('adult_men', 'boys') THEN 'men'
        ELSE ''
      END AS g,
      lower(trim(coalesce(p_position, '')))     AS p1,
      lower(trim(coalesce(p_secondary_position, ''))) AS p2
  )
  SELECT CASE
    -- Coach (and any other) openings: unchanged, everyone of that role.
    WHEN p_opp_type IS DISTINCT FROM 'player' THEN 'match'
    -- 1. Team, as check_application_eligibility: a known gender on the other team is out.
    WHEN v.ogen IN ('women', 'girls') AND v.g IN ('men', 'man', 'male') THEN NULL
    WHEN v.ogen IN ('men', 'boys') AND v.g IN ('women', 'woman', 'female') THEN NULL
    -- 3. EU passport: out only when a nationality is known and none is EU.
    WHEN coalesce(p_eu_required, false)
         AND (p_nat1 IS NOT NULL OR p_nat2 IS NOT NULL)
         AND NOT (coalesce(p_nat1 = ANY (public.eu_country_ids()), false)
               OR coalesce(p_nat2 = ANY (public.eu_country_ids()), false)) THEN NULL
    -- 4. Missing data never excludes: an opening without a position, or a
    --    player without one, keeps what they get today.
    WHEN v.opos = '' OR (v.p1 = '' AND v.p2 = '') THEN 'match'
    -- 5. Main or second position fits.
    WHEN v.opos IN (v.p1, v.p2) THEN 'match'
    -- 2. Goalkeeper openings only to goalkeepers; outfield never to someone
    --    who is only a goalkeeper.
    WHEN v.opos = 'goalkeeper' THEN NULL
    WHEN v.p1 = 'goalkeeper' AND v.p2 IN ('', 'goalkeeper') THEN NULL
    WHEN v.p1 = '' AND v.p2 = 'goalkeeper' THEN NULL
    -- Same team, another outfield position: Activity only.
    ELSE 'same_team'
  END
  FROM v;
$$;

COMMENT ON FUNCTION public.opportunity_audience_tier(text, text, text, boolean, text, text, text, text, integer, integer) IS
  'Who a new opening reaches: match (Activity, push, email), same_team (Activity only) or NULL. One rule for the trigger and notify-vacancy.';

-- The audience of one opening, for the email function. Hidden profiles
-- (admin block, frozen minor) are never in it.
CREATE OR REPLACE FUNCTION public.opportunity_audience(p_opportunity_id uuid)
RETURNS TABLE (profile_id uuid, tier text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p.id, t.tier
  FROM public.opportunities o
  JOIN public.profiles p
    ON p.role = o.opportunity_type::text
   AND p.onboarding_completed = true
   AND (p.is_test_account = false OR public.is_staging_env())
   AND p.id <> o.club_id
   AND p.is_blocked = false
   AND p.frozen_minor_at IS NULL
  CROSS JOIN LATERAL (
    SELECT public.opportunity_audience_tier(
      o.opportunity_type::text, o.position::text, o.gender::text, o.eu_passport_required,
      p.gender, p.playing_category, p.position, p.secondary_position, p.nationality_country_id, p.nationality2_country_id
    ) AS tier
  ) t
  WHERE o.id = p_opportunity_id
    AND t.tier IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.opportunity_audience(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.opportunity_audience(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.opportunity_audience_tier(text, text, text, boolean, text, text, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.opportunity_audience_tier(text, text, text, boolean, text, text, text, text, integer, integer) TO service_role;

-- The trigger: same announcement as before (first publication only), to the
-- audience above. A 'same_team' row carries metadata.quiet = true, which
-- send-push reads to leave the push out; the app shows the row as any other.
CREATE OR REPLACE FUNCTION public.handle_opportunity_published_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  now_ts timestamptz := timezone('utc', now());
  v_club_name text;
BEGIN
  -- Only fire when status transitions to 'open'
  IF TG_OP = 'INSERT' THEN
    IF NEW.status != 'open' THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status != 'open' OR OLD.status IS NOT DISTINCT FROM 'open' THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Founder ruling E: announce a role only the FIRST time it is published.
  -- A reopen / renewal finds the marker row already there and stops here.
  INSERT INTO public.opportunity_first_publications (opportunity_id, first_published_at)
  VALUES (NEW.id, now_ts)
  ON CONFLICT (opportunity_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- Get the publishing club's name for notification metadata
  SELECT full_name INTO v_club_name
  FROM public.profiles
  WHERE id = NEW.club_id;

  -- One notification per member the opening fits (opportunity_audience_tier).
  -- NEW's own fields are used, so this reads the same in BEFORE and AFTER triggers.
  INSERT INTO public.profile_notifications (
    recipient_profile_id,
    actor_profile_id,
    kind,
    source_entity_id,
    metadata,
    target_url,
    created_at,
    updated_at
  )
  SELECT
    p.id,
    NEW.club_id,
    'opportunity_published'::public.profile_notification_kind,
    NEW.id,
    jsonb_build_object(
      'opportunity_id', NEW.id,
      'opportunity_title', NEW.title,
      'club_id', NEW.club_id,
      'club_name', coalesce(v_club_name, 'A club'),
      'opportunity_type', NEW.opportunity_type::text,
      'position', NEW.position::text,
      'location_city', NEW.location_city,
      'location_country', NEW.location_country
    ) || CASE WHEN t.tier = 'same_team' THEN jsonb_build_object('quiet', true) ELSE '{}'::jsonb END,
    '/opportunities/' || NEW.id::text,
    now_ts,
    now_ts
  FROM public.profiles p
  CROSS JOIN LATERAL (
    SELECT public.opportunity_audience_tier(
      NEW.opportunity_type::text, NEW.position::text, NEW.gender::text, NEW.eu_passport_required,
      p.gender, p.playing_category, p.position, p.secondary_position, p.nationality_country_id, p.nationality2_country_id
    ) AS tier
  ) t
  WHERE p.role = NEW.opportunity_type::text
    AND p.onboarding_completed = true
    -- Test accounts are eligible ONLY on staging (house pattern), so the
    -- notification fan-out is QA-able there; on prod this is is_test_account=false.
    AND (p.is_test_account = false OR public.is_staging_env())
    AND p.id != NEW.club_id
    -- Hidden profiles (admin block, frozen minor) get nothing.
    AND p.is_blocked = false
    AND p.frozen_minor_at IS NULL
    AND t.tier IS NOT NULL
  ON CONFLICT (recipient_profile_id, kind, source_entity_id)
    WHERE source_entity_id IS NOT NULL
  DO NOTHING;

  RETURN NEW;
END;
$function$;

-- The rule, checked where it is defined: a wrong edit fails the migration.
DO $check$
DECLARE
  eu int := (public.eu_country_ids())[1];
  non_eu int := (SELECT id FROM public.countries WHERE NOT (id = ANY (public.eu_country_ids())) ORDER BY id LIMIT 1);
  t text;
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- name, type, opp position, opp team, eu, gender, playing category, pos1, pos2, nat1, nat2, expected
      ('women goalkeeper to a women goalkeeper',        'player','goalkeeper','Women',false,'Women',NULL::text,'goalkeeper',NULL,NULL::int,NULL::int,'match'),
      ('women goalkeeper not to a men goalkeeper',      'player','goalkeeper','Women',false,'Men',NULL,'goalkeeper',NULL,NULL,NULL,NULL),
      ('women goalkeeper not to a women defender',      'player','goalkeeper','Women',false,'Women',NULL,'defender','midfielder',NULL,NULL,NULL),
      ('goalkeeper as second position gets it',         'player','goalkeeper','Men',false,'Men',NULL,'defender','goalkeeper',NULL,NULL,'match'),
      ('men defender to a men defender',                'player','defender','Men',false,'Men',NULL,'defender',NULL,NULL,NULL,'match'),
      ('men defender, second position defender',        'player','defender','Men',false,'Men',NULL,'midfielder','defender',NULL,NULL,'match'),
      ('men defender to a men forward: Activity only',  'player','defender','Men',false,'Men',NULL,'forward',NULL,NULL,NULL,'same_team'),
      ('outfield never to someone only a goalkeeper',   'player','defender','Men',false,'Men',NULL,'goalkeeper',NULL,NULL,NULL,NULL),
      ('goalkeeper with outfield second: Activity only','player','midfielder','Men',false,'Men',NULL,'goalkeeper','defender',NULL,NULL,'same_team'),
      ('Mixed reaches women',                           'player','forward','Mixed',false,'Women',NULL,'forward',NULL,NULL,NULL,'match'),
      ('Mixed reaches men',                             'player','forward','Mixed',false,'Men',NULL,'forward',NULL,NULL,NULL,'match'),
      ('Girls to women, not men',                       'player','forward','Girls',false,'Men',NULL,'forward',NULL,NULL,NULL,NULL),
      ('Girls to women',                                'player','forward','Girls',false,'Women',NULL,'forward',NULL,NULL,NULL,'match'),
      ('Boys to men, not women',                        'player','forward','Boys',false,'Women',NULL,'forward',NULL,NULL,NULL,NULL),
      ('missing team on the opening excludes nobody',   'player','forward',NULL,false,'Women',NULL,'forward',NULL,NULL,NULL,'match'),
      ('missing gender on the player never excludes',   'player','forward','Women',false,NULL,NULL,'forward',NULL,NULL,NULL,'match'),
      ('missing position on the opening: as today',     'player',NULL,'Men',false,'Men',NULL,'goalkeeper',NULL,NULL,NULL,'match'),
      ('missing position on the player: as today',      'player','goalkeeper','Men',false,'Men',NULL,NULL,NULL,NULL,NULL,'match'),
      ('no gender, boys team, women opening: out',      'player','forward','Women',false,NULL,'boys','forward',NULL,NULL,NULL,NULL),
      ('no gender, girls team, women opening: match',   'player','forward','Women',false,NULL,'girls','forward',NULL,NULL,NULL,'match'),
      ('no gender, girls team, men opening: out',       'player','forward','Men',false,NULL,'girls','forward',NULL,NULL,NULL,NULL),
      ('no gender, adult_men team, men opening: match', 'player','forward','Men',false,NULL,'adult_men','forward',NULL,NULL,NULL,'match'),
      ('no gender, mixed team: never excluded',         'player','forward','Women',false,NULL,'mixed','forward',NULL,NULL,NULL,'match'),
      ('gender wins over the team category',            'player','forward','Women',false,'Women','adult_men','forward',NULL,NULL,NULL,'match'),
      ('coach opening: every coach',                    'coach',NULL,'Women',true,'Men',NULL,NULL,NULL,NULL,NULL,'match')
    ) AS c(name, otype, opos, ogen, eu, g, cat, p1, p2, n1, n2, expected)
  LOOP
    t := public.opportunity_audience_tier(r.otype, r.opos, r.ogen, r.eu, r.g, r.cat, r.p1, r.p2, r.n1, r.n2);
    IF t IS DISTINCT FROM r.expected THEN
      RAISE EXCEPTION 'opportunity_audience_tier: "%" gave %, expected %', r.name, coalesce(t, 'NULL'), coalesce(r.expected, 'NULL');
    END IF;
  END LOOP;

  -- EU passport, with real country ids.
  IF eu IS NOT NULL AND non_eu IS NOT NULL THEN
    IF public.opportunity_audience_tier('player','forward','Men',true,'Men',NULL,'forward',NULL,non_eu,NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'EU required: a known non-EU nationality must be out';
    END IF;
    IF public.opportunity_audience_tier('player','forward','Men',true,'Men',NULL,'forward',NULL,non_eu,eu) IS DISTINCT FROM 'match' THEN
      RAISE EXCEPTION 'EU required: a second EU nationality must be in';
    END IF;
    IF public.opportunity_audience_tier('player','forward','Men',true,'Men',NULL,'forward',NULL,NULL,NULL) IS DISTINCT FROM 'match' THEN
      RAISE EXCEPTION 'EU required: a missing nationality never excludes';
    END IF;
    IF public.opportunity_audience_tier('player','forward','Men',false,'Men',NULL,'forward',NULL,non_eu,NULL) IS DISTINCT FROM 'match' THEN
      RAISE EXCEPTION 'EU not required: nationality must not matter';
    END IF;
  END IF;
END
$check$;
