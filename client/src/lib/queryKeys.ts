/**
 * React Query key factory — the single vocabulary for query keys.
 *
 * Part of the requestCache → React Query migration (2026-07-29, maturity
 * roadmap #2). requestCache keys were ad-hoc template strings scattered
 * across 28 files, which is how three role-specific strength hooks ended up
 * with three different keys for the IDENTICAL gallery-count query (the
 * "shared round trip" their comments promised never actually happened).
 *
 * Rules:
 *  - Every key lives here. No inline `['foo', id]` literals at call sites.
 *  - Arrays, coarse→fine: ['domain', 'entity', id, ...params].
 *  - Invalidate by prefix: `queryClient.invalidateQueries({ queryKey:
 *    qk.galleryCount(id) })` or a broader prefix for a whole domain.
 */

export const qk = {
  /** gallery_photos count for a profile — shared by every strength hook
   *  (player/coach/umpire) and MediaCard's player/coach tile. */
  galleryCount: (profileId: string | null) => ['gallery', 'count', profileId] as const,
  /** One member's gallery photos added on one UTC day — the full set behind a
   *  Home "Added N new photos" card (media_added rollup, see
   *  generate_media_added_feed_item). Under the 'gallery' prefix so gallery
   *  invalidations refresh it too. */
  activityPhotos: (uploaderId: string, day: string) => ['gallery', 'day', uploaderId, day] as const,
  /** club_media count for a club profile (MediaCard's club tile). */
  clubMediaCount: (clubId: string | null) => ['club-media', 'count', clubId] as const,
  /** career_history entry counts grouped by entry_type (JourneyCard). */
  journeyCounts: (profileId: string | null) => ['journey', 'counts', profileId] as const,
  /** Visible profile_comments count (CommunityCard). */
  commentCount: (profileId: string | null) => ['comments', 'count', profileId] as const,
  /** Player's active opportunity_applications count (OpportunitiesCard). */
  activeApplications: (profileId: string | null) =>
    ['applications', 'active-count', profileId] as const,
  /** Club member count via get_club_members RPC (ClubMembersCard). */
  clubMemberCount: (clubId: string | null) => ['club-members', 'count', clubId] as const,
  /** Squad — own (Club v2 D1.15): the roster from get_club_members, enriched. */
  clubSquadMembers: (clubId: string | null) => ['club-members', 'squad', clubId] as const,
  /** Squad — own: invitations the club sent that are still pending. */
  clubSquadPending: (clubId: string | null) => ['club-members', 'pending', clubId] as const,
  /** Squad — own: the club's active invite link (token + join_count). */
  clubInviteLink: (clubId: string | null) => ['club-members', 'invite-link', clubId] as const,
  /** Squad — own: "Invite someone on Hockia" name search. */
  clubInviteSearch: (clubId: string | null, query: string) => ['club-members', 'invite-search', clubId, query] as const,
  /** Recruiter's saved_profiles count + 3 most recent (SavedCandidatesCard). */
  savedCandidates: (userId: string | null) => ['saved-candidates', 'card', userId] as const,
  /** Coach applied/shortlisted application counts (CoachApplicationsCard). */
  coachApplicationCounts: (profileId: string | null) =>
    ['applications', 'coach-counts', profileId] as const,
  /** Coach's open opportunities + applicant totals (CoachPostedOpportunitiesCard). */
  coachPostedOpportunities: (profileId: string | null) =>
    ['opportunities', 'coach-posted', profileId] as const,
  /** Batch world_clubs logo + league-metadata prefetch (useWorldClubLogo). */
  /** World directory. Lists carry what this viewer may see (clubs on Hockia, open opportunities). */
  worldCountries: () => ['world', 'countries'] as const,
  worldCountry: (viewerId: string | null, slug: string) => ['world', 'country', viewerId, slug] as const,
  worldLeague: (viewerId: string | null, leagueId: string) => ['world', 'league', viewerId, leagueId] as const,
  worldClub: (viewerId: string | null, clubId: string) => ['world', 'club', viewerId, clubId] as const,
  worldClubSearch: (viewerId: string | null, query: string) => ['world', 'search', viewerId, query] as const,
  worldClubLogosBatch: (sortedIds: string[]) =>
    ['world-club-logos', 'batch', sortedIds.join(',')] as const,
  /** Club Pulse availability-ranked candidate pool (useScopedMatches). */
  clubPulsePool: (role: 'player' | 'coach') => ['club-pulse', 'pool', role] as const,
  /** Unread message count (unread store; invalidated by useChat read receipts). */
  unreadCount: (userId: string | null) => ['unread', 'count', userId] as const,
  /** Unseen opportunity alerts count (opportunityNotifications store). */
  opportunityAlerts: (userId: string | null) => ['opportunities', 'alerts', userId] as const,
  /** Notification feed page for the bell (notifications store). */
  profileNotifications: (userId: string | null) => ['notifications', 'feed', userId] as const,
  /** Featured community rail (TopCommunityMembersCarousel) — params collapse
   *  to one string segment so the whole family shares a prefix. */
  topCommunity: (params: string) => ['community', 'top-rail', params] as const,
  /** Total community member count for the "N members" line (PeopleListView). */
  communityCount: (role: string, testScope: string) =>
    ['community', 'count', role, testScope] as const,
  /** Filtered community member pool (PeopleListView.fetchMembers). */
  communityMembers: (viewerScope: string, paramsJson: string) =>
    ['community', 'members', viewerScope, paramsJson] as const,
  /** First photos (max 5) of one member for the Community preview / swipe
   *  deck (get_member_photos). Per member so prefetching the next cards reuses
   *  the cache; under 'gallery' so gallery invalidations refresh it. */
  memberPhotos: (profileId: string) => ['gallery', 'member-photos', profileId] as const,
  /** A member's full-shape profile photo (profiles.avatar_full_url, 2026-10-23) for
   *  the full-screen deck; null = use the square avatar. */
  avatarFull: (profileId: string) => ['profile', 'avatar-full', profileId] as const,
  /** Free-text community search page (PeopleListView.performServerSearch). */
  communitySearch: (viewerScope: string, roleKey: string, query: string) =>
    ['community', 'search', viewerScope, roleKey, query] as const,
  /** Open vacancies feed with joins (OpportunitiesPage). */
  openVacancies: (testScope: string, filterKey: string) =>
    ['opportunities', 'open-feed', testScope, filterKey] as const,
  /** The user's applications — vacancy id + status (OpportunitiesPage). */
  userApplications: (userId: string | null) =>
    ['applications', 'applied-rows', userId] as const,
  /** Conversation list page keyed by pagination cursor (MessagesPage). */
  conversations: (userId: string | null, cursor: string) =>
    ['conversations', 'page', userId, cursor] as const,
  /** Locked full-match / highlight counts for a profile, as this viewer
   *  sees it (get_video_access_summary). Viewer id is part of the key: the
   *  answer differs for the owner, recruiters and everyone else. */
  videoAccessSummary: (profileId: string | null, viewerId: string | null) =>
    ['videos', 'access-summary', profileId, viewerId] as const,
  /** The owner's pending one-time full-match privacy notice (user_pulse_items). */
  fullMatchPrivacyNotice: (userId: string | null) =>
    ['pulse', 'full-match-privacy-notice', userId] as const,
  /** A player's visas & work permits (player_work_permits; RLS: owner + recruiters). */
  workPermits: (playerId: string | null) => ['work-permits', playerId] as const,
  /** Whether the Open to play switch is offered to this profile (18+ players). */
  canToggleOpenToPlay: (profileId: string | null) => ['open-to-play', 'can-toggle', profileId] as const,
  /** Club and coach viewers of the owner's profile this week (get_my_week_viewers). */
  weekViewers: (userId: string | null) => ['pulse', 'week-viewers', userId] as const,
  /** Open roles for the owner's role type posted in the last 7 days. */
  newRolesThisWeek: (userId: string | null, forRole: string) => ['pulse', 'new-roles', userId, forRole] as const,
}
