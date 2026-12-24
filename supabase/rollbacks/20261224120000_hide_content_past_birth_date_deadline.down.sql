-- Rollback for 20261224120000_hide_content_past_birth_date_deadline.sql
-- The same functions go back to profile_is_hidden, rewritten in place.
DO $down$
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
  c_pat constant text := 'profile_is_uncontactable\s*\(\s*([a-z_0-9]+)\.is_blocked\s*,\s*\1\.frozen_minor_at\s*,\s*\1\.role\s*,\s*\1\.date_of_birth\s*,\s*\1\.dob_required_since\s*\)';
  r record;
BEGIN
  FOR r IN
    SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prokind = 'f'
       AND p.proname = ANY (c_targets)
       AND p.prosrc ~ c_pat
  LOOP
    EXECUTE regexp_replace(pg_get_functiondef(r.oid), c_pat,
                           'profile_is_hidden(\1.is_blocked, \1.frozen_minor_at)', 'g');
  END LOOP;
END
$down$;
