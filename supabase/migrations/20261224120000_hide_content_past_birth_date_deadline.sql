-- ============================================================================
-- Hidden past the birth date deadline: the member's content and name too
-- ============================================================================
-- Second step of the founder decision of 2026-12-23. The first step
-- (20261224090000) hid the profile row itself. The definer functions that
-- show or count people elsewhere (feed, comments, posts, references,
-- connections, who viewed me, conversation list, brand followers, search,
-- the digests and reminders sent to clubs, admin application numbers) still
-- tested profile_is_hidden (admin block or frozen minor). They now test
-- profile_is_uncontactable, which adds: a player, coach or umpire with no
-- birth date whose 14 days are over. Clubs and brands are unaffected (the
-- role check is inside the predicate).
--
-- HOW. Each function is rewritten in place from its live definition, the
-- pattern this repository already uses (20260707190000, 20260708120000 ...):
--   profile_is_hidden(a.is_blocked, a.frozen_minor_at)
--   -> profile_is_uncontactable(a.is_blocked, a.frozen_minor_at, a.role,
--                               a.date_of_birth, a.dob_required_since)
-- Only when `a` is a row of public.profiles in that function, which the loop
-- verifies before touching it; otherwise the migration stops. Language,
-- SECURITY DEFINER, search_path and grants are untouched (CREATE OR REPLACE
-- from pg_get_functiondef keeps them). Bodies were compared with production
-- on 2026-12-24: identical to staging.
--
-- LEFT ALONE ON PURPOSE
--   admin_send_removed_account_notice  the "removed for spam" notice must
--                                      stay independent of this rule
--   fetch_club_opportunities_with_counts  invoker rights: members hold no
--                                      column grant on date_of_birth; it gets
--                                      the stricter rule through RLS
--   profile_is_suggestible             takes the two flags as arguments
--   generate_*_feed_item triggers      read a narrow row variable; the owner
--                                      cannot act while the birth date step
--                                      blocks the app
--   get_home_gear_rail, get_marketplace, make_offer  test a narrow row variable
--
-- NOT COVERED: stored counters (unread badge, friend count, comment and like
-- counts) are kept by triggers and do not look at any hidden rule, for
-- blocked accounts either. See docs/engineering/security.md.
-- ============================================================================

DO $mig$
DECLARE
  c_targets constant text[] := ARRAY[
    '_guard_client_conversation_start',
    '_guard_client_message_sender',
    'admin_get_application_status_breakdown',
    'admin_get_ecosystem_reach',
    'applicant_can_view_opportunity',
    'apply_renewal_action',
    'brand_is_visible',
    'brand_offer_eligible_for',
    'can_toggle_open_to_play',
    'close_expired_opportunities',
    'club_reminder_candidates',
    'enforce_message_not_blocked',
    'enqueue_application_digests',
    'enqueue_availability_check_ins',
    'enqueue_profile_view_emails',
    'enqueue_profile_view_pulse_items',
    'get_ambassador_candidates',
    'get_brand_ambassadors_public',
    'get_brand_by_slug',
    'get_brand_feed',
    'get_brand_followers',
    'get_brand_offer_reach',
    'get_brands',
    'get_feed_item_comments',
    'get_friends_in_common',
    'get_home_feed',
    'get_home_feed_new_count',
    'get_home_feed_v2',
    'get_home_posts_new_count',
    'get_market_moves',
    'get_my_brand_analytics',
    'get_my_brand_offer_totals',
    'get_my_brand_offers',
    'get_my_brand_results',
    'get_my_goal_actions',
    'get_my_profile_view_stats',
    'get_my_profile_viewers',
    'get_my_roles_health',
    'get_my_week_viewers',
    'get_my_weekly_visibility',
    'get_people_you_may_know',
    'get_post_comments',
    'get_profile_ages',
    'get_profile_connections',
    'get_profile_posts',
    'get_profile_references',
    'get_user_conversations',
    'get_video_access_summary',
    'is_recruiter',
    'member_can_view_closed_opportunity',
    'owner_profile_is_visible',
    'run_opportunity_freshness',
    'search_clubs_for_transfer',
    'search_content',
    'search_world_clubs',
    'send_profile_view_notifications',
    'similar_open_opportunities',
    'viewer_can_view_open_opportunity'
  ];
  c_pat constant text := 'profile_is_hidden\s*\(\s*([a-z_0-9]+)\.is_blocked\s*,\s*\1\.frozen_minor_at\s*\)';
  c_new constant text := 'profile_is_uncontactable(\1.is_blocked, \1.frozen_minor_at, \1.role, \1.date_of_birth, \1.dob_required_since)';
  r record;
  v_def text;
  v_new text;
  v_alias text;
  v_seen int := 0;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, p.prosecdef, p.prosrc
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prokind = 'f'
       AND p.proname = ANY (c_targets)
     ORDER BY p.proname, p.oid
  LOOP
    v_seen := v_seen + 1;

    -- Already done (re-run): nothing to do.
    IF r.prosrc NOT LIKE '%profile_is_hidden%' THEN
      CONTINUE;
    END IF;

    IF NOT r.prosecdef THEN
      RAISE EXCEPTION '% is not SECURITY DEFINER: it cannot read date_of_birth as the member', r.proname;
    END IF;

    -- Every alias the swap touches must be a row of public.profiles here.
    FOR v_alias IN
      SELECT DISTINCT m[1] FROM regexp_matches(r.prosrc, c_pat, 'g') AS m
    LOOP
      IF r.prosrc !~* ('(from|join)\s+(public\.)?profiles\s+(as\s+)?' || v_alias || '\M') THEN
        RAISE EXCEPTION '%: alias % is not a profiles row', r.proname, v_alias;
      END IF;
    END LOOP;

    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(v_def, c_pat, c_new, 'g');

    IF v_new LIKE '%profile_is_hidden%' THEN
      RAISE EXCEPTION '%: a use of profile_is_hidden does not follow the alias pattern', r.proname;
    END IF;

    EXECUTE v_new;
  END LOOP;

  IF v_seen < array_length(c_targets, 1) THEN
    RAISE EXCEPTION 'expected % functions, found %', array_length(c_targets, 1), v_seen;
  END IF;

  -- Self-check: none of the targets is left on the looser predicate.
  SELECT string_agg(p.proname, ', ') INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = ANY (c_targets)
     AND p.prosrc LIKE '%profile_is_hidden%';
  IF v_def IS NOT NULL THEN
    RAISE EXCEPTION 'still on profile_is_hidden: %', v_def;
  END IF;
END
$mig$;
