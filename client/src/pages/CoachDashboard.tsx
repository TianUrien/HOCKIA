import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import {
  EditProfileModal,
  FriendsTab,
  ReferencesTab,
  PublicReferencesSection,
  PublicViewBanner,
  CategoryConfirmationBanner,
} from '@/components'
import Header from '@/components/Header'
import JourneyTab from '@/components/JourneyTab'
import MediaTab from '@/components/MediaTab'
import CommentsTab from '@/components/CommentsTab'
import OpportunitiesTab from '@/components/OpportunitiesTab'
import ProfilePostsTab from '@/components/ProfilePostsTab'
import SignInPromptModal from '@/components/SignInPromptModal'
import AboutMeCard from '@/components/dashboard/bento/AboutMeCard'
import ConnectionsPreview from '@/components/profile/ConnectionsPreview'
import HeroIdentityCard from '@/components/dashboard/bento/HeroIdentityCard'
import ScoutingCard from '@/components/profile/ScoutingCard'
import CoachCommunityHub from '@/components/community/CoachCommunityHub'
import PublicCommunityView from '@/components/community/PublicCommunityView'
import type { Profile } from '@/lib/supabase'
import { supabase } from '@/lib/supabase'
import { Navigate, useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom'
import { useToastStore } from '@/lib/toast'
import { useNotificationStore } from '@/lib/notifications'
import { useCoachProfileStrength } from '@/hooks/useCoachProfileStrength'
import { trackReferenceBadgeClick } from '@/lib/analytics'
import { useWorldClubLogo } from '@/hooks/useWorldClubLogo'
import { useTabDeepLinkScroll } from '@/hooks/useTabDeepLinkScroll'
import { usePortfolioAnchorScroll } from '@/hooks/usePortfolioAnchorScroll'
import PortfolioSectionNav from '@/components/profile/PortfolioSectionNav'
import PublicConnectionsPage from '@/components/profile/PublicConnectionsPage'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useProfileKeyFacts } from '@/hooks/useProfileKeyFacts'
import { useClubViewOfPlayer } from '@/hooks/useClubViewOfPlayer'
import { KeyFactsGrid } from '@/components/profile/KeyFactsGrid'
import { ShortlistRoleSheet } from '@/components/profile/ClubViewCards'
import PlayerProfileV2 from '@/components/profile/v2/PlayerProfileV2'
import { useEditProfileScreen } from '@/components/profile/mobile/useEditProfileScreen'
import PushStack, { type StackScreen } from '@/components/nav/PushStack'
import { memberLeaf, type MemberLeafId } from '@/components/profile/mobile/memberLeaf'
import { LEAF_FROM_PROFILE, useLeafNavigation } from '@/hooks/useLeafNavigation'
import { AboutSheet } from '@/components/profile/mobile/AboutSheet'
import { isRecruitingViewer } from '@/lib/recruiterAccess'
import { recruiterMinorMessage, recruiterCannotStartWith } from '@/lib/recruiterMinor'
import type { KeyFactsViewer } from '@/lib/keyFacts'
import { signInPath } from '@/lib/redirectIntent'
import type { PlayerProfileShape } from '@/pages/PlayerDashboard'
import { useProfileT } from '@/i18n/ns/profile'
import { startCreate } from '@/components/create/createStartStore'

// `?section=` query param → DOM anchor id. Drives the deep-link scroll
// for notifications and shareable URLs. Mirrors PlayerDashboard so
// /coaches/:username?section=connections lands on the Connections
// section inside the Community hub.
const COACH_SECTION_ANCHORS = {
  connections: 'community-connections',
  references: 'community-references',
  comments: 'community-comments',
  posts: 'community-posts',
} as const

type TabType =
  | 'profile'
  | 'media'
  | 'journey'
  | 'references'
  | 'friends'
  | 'comments'
  | 'posts'
  | 'community'
  | 'opportunities'

// Centralised whitelist so URL parsing + push handlers stay in sync.
// 'community' renders the CoachCommunityHub. 'opportunities' is recruiter-
// only and unlocks an OpportunitiesTab surface for posting/managing
// opportunities (Coach uses the same `coach_recruits_for_team` gate the
// Bento RecruitingCard uses).
const VALID_TABS: TabType[] = [
  'profile',
  'media',
  'journey',
  'references',
  'friends',
  'comments',
  'posts',
  'community',
  'opportunities',
]

// Legacy aliases — the 'vacancies' section id was renamed to
// 'opportunities' in PR #101 (?tab=vacancies → ?tab=opportunities).
// The redesigned dashboard uses route segments instead of query params,
// so this also covers `/dashboard/profile/vacancies` →
// `/dashboard/profile/opportunities`. Maps stale notification + bookmark
// URLs to the canonical section at parse time; the redirect effect
// below rewrites the URL bar so browser history shows the new slug.
const LEGACY_SECTION_ALIASES: Record<string, TabType> = {
  vacancies: 'opportunities',
  // CASI production QA: ?tab=connections silently routed to overview
  // because 'connections' is a sub-section inside the community tab
  // (see navigateToCommunitySection below), not a top-level dashboard
  // tab. Map the legacy ?tab=connections to 'community' so deep links
  // from notifications / bookmarks land on the right surface.
  connections: 'community',
}

/** The phone sub-screen a section opens, pushed over the profile. The old hub
 *  ('community') splits into Friends and References by its ?section=. */
function coachPhoneLeaf(tab: TabType, section: string | null, readOnly: boolean): MemberLeafId | null {
  switch (tab) {
    case 'journey': return 'career'
    case 'media': return readOnly ? 'gallery' : 'manage-photos'
    case 'community': return section === 'references' || section === 'comments' || section === 'posts' ? section : 'friends'
    case 'references':
    case 'friends':
    case 'comments':
    case 'posts': return tab
    default: return null
  }
}

const resolveLegacySection = (section: string | undefined): TabType | null =>
  section && LEGACY_SECTION_ALIASES[section] ? LEGACY_SECTION_ALIASES[section] : null

export type CoachProfileShape =
  Partial<Profile> &
  // Server-computed age for visitor views (raw DOB is owner-only post
  // age-gate; public fetches attach this from get_profile_ages).
  { server_age?: number | null } &
  Pick<
    Profile,
    | 'id'
    | 'role'
    | 'full_name'
    | 'avatar_url'
    | 'base_location'
    | 'bio'
    | 'nationality'
    | 'nationality_country_id'
    | 'nationality2_country_id'
    | 'gender'
    | 'email'
    | 'contact_email'
    | 'contact_email_public'
    | 'current_club'
  >

interface CoachDashboardProps {
  profileData?: CoachProfileShape
  readOnly?: boolean
  /** When true and readOnly is true, shows a banner indicating user is
   *  viewing their own public profile */
  isOwnProfile?: boolean
}

export default function CoachDashboard({
  profileData,
  readOnly = false,
  isOwnProfile = false,
}: CoachDashboardProps) {
  const { profile: authProfile, user } = useAuthStore()
  const refreshAuthProfile = useAuthStore((s) => s.refreshProfile)
  const profile = (profileData ?? authProfile) as CoachProfileShape | null
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { addToast } = useToastStore()
  const t = useProfileT()

  /** Visitor-view back button. See matching handler + comment in
   *  PlayerDashboard — when location.key === 'default' the user
   *  arrived via a deep link with no in-app history, so navigate(-1)
   *  would exit HOCKIA entirely. Fall back to /community in that
   *  case. */
  const handleBack = () => {
    if (location.key === 'default') {
      navigate('/community')
    } else {
      navigate(-1)
    }
  }

  // Section comes from the URL route segment, not a ?tab= param. Same
  // pattern as PlayerDashboard's PR2 route promotion.
  //  - Owner:  /dashboard/profile/:section  (DashboardRouter dispatches)
  //  - Visitor: /coaches/:username/:section, /coaches/id/:id/:section
  const routeParams = useParams<{ section?: string; username?: string; id?: string }>()
  const sectionFromRoute = routeParams.section as TabType | undefined
  // Legacy 'vacancies' segment resolves to 'opportunities' silently so
  // old notification links / saved bookmarks still land on the right
  // surface while the URL-rewrite effect below fixes the address bar.
  const aliasedSection = resolveLegacySection(sectionFromRoute) ?? sectionFromRoute
  const sectionIsValid = aliasedSection
    ? (VALID_TABS as string[]).includes(aliasedSection)
    : true
  const activeTab: TabType =
    aliasedSection && (VALID_TABS as string[]).includes(aliasedSection)
      ? aliasedSection
      : 'profile'

  // Document title reflects the dashboard sub-route so tab strips +
  // browser history make sense at a glance. Labels mirror the UI
  // section names. For visitor (readOnly) views, prefix with the
  // viewed coach's name so the tab is identifiable in browser history
  // — otherwise every coach's profile would read "Coach dashboard".
  // 'community' on the owner side maps to "My Network" to disambiguate
  // from the global /community marketplace route.
  const visitedName = readOnly ? profile?.full_name : null
  const ownerTabTitle: Record<TabType, string> = {
    profile: t('coachDashboard.ownerTitle.profile'),
    media: t('coachDashboard.ownerTitle.media'),
    journey: t('coachDashboard.ownerTitle.journey'),
    references: t('coachDashboard.ownerTitle.references'),
    friends: t('coachDashboard.ownerTitle.friends'),
    comments: t('coachDashboard.ownerTitle.comments'),
    posts: t('coachDashboard.ownerTitle.posts'),
    community: t('coachDashboard.ownerTitle.community'),
    opportunities: t('coachDashboard.ownerTitle.opportunities'),
  }
  const visitorTabSuffix: Record<TabType, string | null> = {
    profile: null,
    media: t('coachDashboard.visitorTitle.media'),
    journey: t('coachDashboard.visitorTitle.journey'),
    references: t('coachDashboard.visitorTitle.references'),
    friends: t('coachDashboard.visitorTitle.friends'),
    comments: t('coachDashboard.visitorTitle.comments'),
    posts: t('coachDashboard.visitorTitle.posts'),
    community: t('coachDashboard.visitorTitle.community'),
    opportunities: t('coachDashboard.visitorTitle.opportunities'),
  }
  const visitorSuffix = visitorTabSuffix[activeTab]
  const computedTitle = visitedName
    ? visitorSuffix
      ? t('coachDashboard.visitorTitle.withSection', { name: visitedName, section: visitorSuffix })
      : visitedName
    : ownerTabTitle[activeTab]
  useDocumentTitle(computedTitle)

  // Legacy route-segment redirect — old links to
  // /dashboard/profile/vacancies (and the visitor equivalents) rewrite
  // to /opportunities so the URL bar reflects the new canonical slug.
  // Companion to LEGACY_SECTION_ALIASES, which already mapped the
  // section internally; this effect updates browser history.
  useEffect(() => {
    if (!sectionFromRoute) return
    const aliased = resolveLegacySection(sectionFromRoute)
    if (!aliased) return
    if (readOnly) {
      const base = routeParams.username
        ? `/coaches/${routeParams.username}`
        : routeParams.id
          ? `/coaches/id/${routeParams.id}`
          : null
      if (base) navigate(`${base}/${aliased}`, { replace: true })
    } else {
      navigate(`/dashboard/profile/${aliased}`, { replace: true })
    }
  }, [sectionFromRoute, readOnly, routeParams.username, routeParams.id, navigate])

  // /dashboard/profile/<unknown> redirects to /dashboard/profile so
  // typos and stale notification links don't silently render the
  // wrong surface. Mirrors PlayerDashboard.
  useEffect(() => {
    if (sectionFromRoute && !sectionIsValid) {
      if (readOnly) {
        const base = routeParams.username
          ? `/coaches/${routeParams.username}`
          : routeParams.id
            ? `/coaches/id/${routeParams.id}`
            : null
        if (base) navigate(base, { replace: true })
      } else {
        navigate('/dashboard/profile', { replace: true })
      }
    }
  }, [sectionFromRoute, sectionIsValid, readOnly, routeParams.username, routeParams.id, navigate])

  const [showEditModal, setShowEditModal] = useState(false)
  const [editField, setEditField] = useState<'category' | null>(null)
  const openEditAt = (field: 'category') => { setEditField(field); setShowEditModal(true) }
  // About opens in place over the profile on phones (design spec 2026-12-13).
  const [aboutOpen, setAboutOpen] = useState(false)
  const [showSignInPrompt, setShowSignInPrompt] = useState(false)

  // ?action=edit deep-link from Home cards (AvailabilityCheckIn 'Not now')
  // opens the editor. Owner view only — never in the read-only public profile
  // render. Ref-guarded so it fires once and a later searchParams change can't
  // reopen it.
  const editDeepLinkRef = useRef(false)
  useEffect(() => {
    if (readOnly || editDeepLinkRef.current) return
    if (searchParams.get('action') === 'edit') {
      editDeepLinkRef.current = true
      setShowEditModal(true)
    }
  }, [readOnly, searchParams])
  const [sendingMessage, setSendingMessage] = useState(false)
  const [triggerCreateVacancy, setTriggerCreateVacancy] = useState(false)
  const claimCommentHighlights = useNotificationStore((state) => state.claimCommentHighlights)
  const clearCommentNotifications = useNotificationStore((state) => state.clearCommentNotifications)
  const commentHighlightVersion = useNotificationStore((state) => state.commentHighlightVersion)
  const [highlightedComments, setHighlightedComments] = useState<Set<string>>(new Set())

  // Profile strength refresh stays wired so other consumers
  // (ProfileCompletionCard on the home feed, community tier badges)
  // see fresh denormalized counts after profile edits here. The
  // dashboard itself no longer renders a percentage — recruitment
  // signals live in RecruitmentVisibilityWidget below the Hero.
  const strength = useCoachProfileStrength({
    profile: readOnly ? null : (profileData ?? authProfile) as CoachProfileShape | null,
  })

  const currentWorldClubId = (profile as Partial<Profile> | null)?.current_world_club_id ?? null
  const currentClubLogo = useWorldClubLogo(currentWorldClubId)

  const sectionParam = searchParams.get('section')

  // Legacy ?tab=X migration. Mirrors PlayerDashboard's effect — the
  // coach version of the same migration so old notification links
  // (/dashboard/profile?tab=journey) still land on the right section
  // without touching the notification templates.
  useEffect(() => {
    const rawTab = searchParams.get('tab')
    if (!rawTab) return
    // Apply legacy alias first (e.g. connections → community), then check
    // VALID_TABS so an unknown alias no longer silently falls through to
    // the default Overview tab — it lands on the mapped target instead.
    const resolved = (resolveLegacySection(rawTab) ?? rawTab) as TabType
    if (!(VALID_TABS as string[]).includes(resolved)) return

    const next = new URLSearchParams(searchParams)
    next.delete('tab')
    const qs = next.toString()
    const qsSuffix = qs ? `?${qs}` : ''

    let path: string
    if (readOnly) {
      const base = routeParams.username
        ? `/coaches/${routeParams.username}`
        : routeParams.id
          ? `/coaches/id/${routeParams.id}`
          : null
      if (!base) return
      path = resolved === 'profile' ? base : `${base}/${resolved}`
    } else {
      path = resolved === 'profile' ? '/dashboard/profile' : `/dashboard/profile/${resolved}`
    }

    navigate(`${path}${qsSuffix}`, { replace: true })
  }, [searchParams, routeParams.username, routeParams.id, readOnly, navigate])

  // Phone: every section is a screen pushed over the profile, which opens at
  // its own top; only a desktop section scrolls into view.
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const phoneLeaf = isPhone ? coachPhoneLeaf(activeTab, sectionParam, readOnly) : null

  useTabDeepLinkScroll({
    activeTab,
    tabParam: isPhone ? null : sectionFromRoute ?? null,
    sectionParam: phoneLeaf ? null : sectionParam,
    sectionAnchors: COACH_SECTION_ANCHORS,
  })

  // Refresh profile strength when switching tabs.
  useEffect(() => {
    if (!readOnly) {
      void strength.refresh()
    }
  }, [activeTab, readOnly]) // eslint-disable-line react-hooks/exhaustive-deps

  // Comment notifications — claim highlights when entering the
  // comments tab so the UI flashes the freshly-arrived comments.
  useEffect(() => {
    if (readOnly) return

    if (activeTab !== 'comments') {
      if (highlightedComments.size > 0) {
        setHighlightedComments(new Set())
      }
      return
    }

    const ids = claimCommentHighlights()
    const hasNewHighlights = ids.some((id) => !highlightedComments.has(id))
    if (hasNewHighlights) {
      setHighlightedComments((prev) => {
        const next = new Set(prev)
        ids.forEach((id) => next.add(id))
        return next
      })
    }

    void clearCommentNotifications()
  }, [activeTab, claimCommentHighlights, clearCommentNotifications, commentHighlightVersion, readOnly, highlightedComments])

  const handleTabChange = useMemo(
    () => (tab: TabType) => {
      const wasSameTab = activeTab === tab

      const preserved = new URLSearchParams(searchParams)
      preserved.delete('tab')
      if (isPhone) for (const key of ['section', 'ask', 'action']) preserved.delete(key)
      const qs = preserved.toString()
      const qsSuffix = qs ? `?${qs}` : ''

      let path: string
      if (readOnly) {
        const base = routeParams.username
          ? `/coaches/${routeParams.username}`
          : routeParams.id
            ? `/coaches/id/${routeParams.id}`
            : null
        if (!base) return
        path = tab === 'profile' ? base : `${base}/${tab}`
      } else {
        path = tab === 'profile' ? '/dashboard/profile' : `/dashboard/profile/${tab}`
      }

      // Phone: a push, so Back (the bar, the swipe and Android's) returns to the profile.
      if (isPhone && tab !== 'profile') { navigate(`${path}${qsSuffix}`, { state: LEAF_FROM_PROFILE }); return }
      navigate(`${path}${qsSuffix}`, { replace: true })

      // Tap on the same tab → replay scroll (mirrors Player).
      if (wasSameTab && tab !== 'profile') {
        const performTabContentScroll = () => {
          const el = document.getElementById('profile-tab-content')
          if (el && typeof el.scrollIntoView === 'function') {
            try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }) } catch { /* noop */ }
          }
        }
        window.requestAnimationFrame(performTabContentScroll)
        window.setTimeout(performTabContentScroll, 400)
      }
    },
    [activeTab, isPhone, navigate, readOnly, routeParams.id, routeParams.username, searchParams],
  )

  // PUBLIC PORTFOLIO deep links — visitor /:section URLs scroll to the
  // inline section anchor (mirror of PlayerDashboard; /friends and profile
  // excluded — no map entry → null → hook no-ops). Must stay ABOVE the
  // !profile guard.
  const portfolioAnchors: Partial<Record<TabType, string>> = {
    journey: 'portfolio-journey',
    media: 'portfolio-media',
    references: 'community-references',
    comments: 'community-comments',
    posts: 'community-posts',
    community: 'community-references',
  }
  usePortfolioAnchorScroll(readOnly && !isPhone ? portfolioAnchors[activeTab] ?? null : null)

  // The reference tapped on the profile; forgotten once the screen closes.
  const [openReferenceId, setOpenReferenceId] = useState<string | null>(null)
  const referencesOpen = phoneLeaf === 'references'
  const referencesWereOpen = useRef(false)
  useEffect(() => {
    if (referencesWereOpen.current && !referencesOpen) setOpenReferenceId(null)
    referencesWereOpen.current = referencesOpen
  }, [referencesOpen])
  const leafNav = useLeafNavigation({
    open: phoneLeaf !== null,
    pending: searchParams.has('tab'),
    toProfile: () => handleTabChange('profile'),
  })

  // D2 · coach key facts (phone): specialization · categories · current role ·
  // available · passport · age replace the stats strip. Desktop stays v1.
  const isLanding = isPhone || activeTab === 'profile'
  const d2 = isPhone
  const viewAsClub = readOnly && isOwnProfile && searchParams.get('view') === 'club'
  const keyFactsViewer: KeyFactsViewer = !readOnly ? 'owner' : viewAsClub || isRecruitingViewer(authProfile) ? 'recruiter' : 'public'
  const keyFacts = useProfileKeyFacts({ profile: profile as unknown as PlayerProfileShape | null, viewer: keyFactsViewer, videoCounts: null, enabled: isLanding })
  const clubView = useClubViewOfPlayer(readOnly && !isOwnProfile && profile ? profile : null)
  const [rolePicker, setRolePicker] = useState(false)

  // Edit profile: a pushed screen on the phone, the dialog on desktop.
  const closeEdit = () => { setShowEditModal(false); setEditField(null) }
  const editOnPhone = isPhone && !readOnly && profile?.role === 'coach'
  const editScreen = useEditProfileScreen({ open: showEditModal && editOnPhone, role: 'coach', field: editField, onClose: closeEdit })

  if (!profile) return null

  const handleSendMessage = async () => {
    if (!user) {
      setShowSignInPrompt(true)
      return
    }
    if (!profileData) return
    if (user.id === profileData.id) {
      addToast(t('coachDashboard.errors.messageSelf'), 'error')
      return
    }

    setSendingMessage(true)
    try {
      const { data: existingConv, error: fetchError } = await supabase
        .from('conversations')
        .select('id')
        .or(
          `and(participant_one_id.eq.${user.id},participant_two_id.eq.${profileData.id}),and(participant_one_id.eq.${profileData.id},participant_two_id.eq.${user.id})`,
        )
        .maybeSingle()

      if (fetchError) throw fetchError

      // returnTo state — see PlayerDashboard.handleSendMessage for
      // rationale. MessagesPage back button uses this to return to
      // this profile instead of the inbox.
      const returnTo = location.pathname + location.search
      if (existingConv?.id) {
        navigate(`/messages?conversation=${existingConv.id}`, { state: { returnTo } })
      } else if (recruiterCannotStartWith(authProfile, profileData.server_age)) {
        // Founder ruling 2026-10-06: clubs and recruiting coaches cannot start a
        // conversation with an under-18 (existing conversations still open above).
        addToast(recruiterMinorMessage(), 'info')
      } else {
        navigate(`/messages?new=${profileData.id}`, { state: { returnTo, messageOrigin: 'Profile' } })
      }
    } catch (error) {
      logger.error('Error starting conversation:', error)
      addToast(t('coachDashboard.errors.startConversation'), 'error')
    } finally {
      setSendingMessage(false)
    }
  }

  const handleViewPublic = () => {
    const slug = profile.username ? profile.username : `id/${profile.id}`
    navigate(`/coaches/${slug}`)
  }

  // Hero pills route to the Community hub.
  const navigateToCommunitySection = (section: 'connections' | 'references') => {
    if (readOnly) {
      const base = routeParams.username
        ? `/coaches/${routeParams.username}`
        : routeParams.id
          ? `/coaches/id/${routeParams.id}`
          : null
      if (!base) return
      navigate(`${base}/community?section=${section}`, { replace: true })
    } else {
      navigate(`/dashboard/profile/community?section=${section}`, { replace: true })
    }
  }

  const handleReferencesClick = (referenceId: string | null = null) => {
    trackReferenceBadgeClick('coach', profile.accepted_reference_count ?? 0)
    setOpenReferenceId(referenceId)
    if (isPhone) handleTabChange('references')
    else navigateToCommunitySection('references')
  }

  const handleFriendsClick = () => navigateToCommunitySection('connections')

  // Phone: the coach's own list in Opportunities ("Mine"), where they are managed.
  const handleManageOpportunities = () => (isPhone ? navigate('/opportunities?view=mine', { state: { ownRoles: true } }) : handleTabChange('opportunities'))

  // Primary CTA for the CoachPostedOpportunitiesCard. Two responsibilities:
  //
  //   1. Auto-enable recruiter mode for the coach.
  //      The opportunities INSERT policy gates coach writes on
  //      coach_recruits_for_team=true (migration 20260505000000).
  //      The dashboard exposes the Create CTA to ALL coaches now, so
  //      we implicitly opt the coach into recruiter mode by flipping
  //      the flag on first Create click. QA-flagged 403 on POST
  //      /opportunities was caused by this mismatch.
  //
  //   2. Trigger the create modal + route to the vacancies surface.
  //      OpportunitiesTab.triggerCreate opens the modal on mount;
  //      we navigate AFTER the flag update so the RLS check reads
  //      the fresh profile state.
  const handleCreateOpportunity = async () => {
    if (profile?.role === 'coach' && profile.coach_recruits_for_team !== true) {
      try {
        const { error } = await supabase
          .from('profiles')
          .update({ coach_recruits_for_team: true })
          .eq('id', profile.id)
        if (error) throw error
        // Refresh the auth store so the dashboard hero immediately
        // shows the "Recruiting players" badge.
        await refreshAuthProfile()
      } catch (err) {
        logger.error('[CoachDashboard] failed to enable recruiter mode', err)
        addToast(
          t('coachDashboard.errors.recruiterMode'),
          'error',
        )
        return
      }
    }
    // The start sheet on a phone, then the three-step Post flow, as for clubs.
    startCreate('opportunity', navigate)
  }

  // Phone: old links keep working, on the screens that replaced these sections.
  if (isPhone && !readOnly) {
    if (activeTab === 'opportunities') return <Navigate to="/opportunities?view=mine" replace />
    if (activeTab === 'friends' && sectionParam === 'incoming') return <Navigate to="/inbox/requests" replace />
  }

  const stackTop: StackScreen | null = editScreen ?? (phoneLeaf
    ? memberLeaf(phoneLeaf, {
        profile: profile as Profile,
        mode: readOnly ? 'public' : 'own',
        back: leafNav.back,
        swipe: leafNav.swipe,
        openReferenceId,
        highlightedCommentIds: highlightedComments,
      })
    : null)

  return (
    <div className={`min-h-screen ${isLanding ? 'bg-white' : 'bg-gray-50'}`}>
      {/* Phone: no app header on a profile, own or public — the cover carries
          back · share (visitor) or share · gear (owner), as on the player profile. */}
      <Header mobileHidden />

      {readOnly && isOwnProfile && <PublicViewBanner compactOnPhone clubView={viewAsClub} />}

      {/* Own profile on phone: the hero cover carries Share + Settings (as for
          players), so there is no separate Profile title row above it. */}
      <PushStack
        enabled={isPhone}
        top={stackTop}
        base={(
      <main className={`max-w-7xl mx-auto px-4 md:px-6 ${isLanding ? 'pt-0' : 'pt-[calc(env(safe-area-inset-top)+1rem)]'} lg:pt-24 pb-12 space-y-5 md:space-y-6`}>
        {isLanding ? (
          // Profile v2 — coach, phone (Figma PR8 public / PR12 own).
          <div className="-mx-4 !mt-0 md:-mx-6">
            {!readOnly && <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} />}
            {!readOnly && Boolean(profile.category_confirmation_needed) && (
              <div className="px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:pt-0">
                <CategoryConfirmationBanner needsConfirmation onConfirm={() => openEditAt('category')} />
              </div>
            )}
            <PlayerProfileV2
              profile={profile as unknown as PlayerProfileShape}
              readOnly={readOnly}
              isOwnProfile={isOwnProfile}
              facts={keyFacts.facts}
              currentClubLogo={currentClubLogo}
              recruiter={viewAsClub
                ? { enabled: true, preview: true, shortlisted: false }
                : {
                    enabled: clubView.enabled,
                    fit: clubView.fit,
                    shortlisted: clubView.shortlisted,
                    busy: clubView.busy,
                    onShortlist: () => {
                      if (clubView.roles.length === 0) void clubView.shortlistDefault()
                      else if (clubView.roles.length === 1) void clubView.shortlistForRole(clubView.roles[0])
                      else setRolePicker(true)
                    },
                  }}
              onMessage={handleSendMessage}
              sendingMessage={sendingMessage}
              onEdit={(field) => (field === 'about' && isPhone ? setAboutOpen(true) : setShowEditModal(true))}
              onOpenSection={(section) => (section === 'open-to-play' || section === 'passports' ? setShowEditModal(true) : handleTabChange(section as never))}
              onOpenReferences={() => handleReferencesClick()}
              onOpenReference={(id) => handleReferencesClick(id)}
              onViewPublic={handleViewPublic}
              onViewAsClub={() => navigate(`/coaches/${profile.username ? profile.username : `id/${profile.id}`}?view=club`)}
              onPostRole={() => void handleCreateOpportunity()}
              onOpenRoles={handleManageOpportunities}
            />
            {clubView.enabled && (
              <ShortlistRoleSheet
                open={rolePicker}
                roles={clubView.roles}
                shortlistedRoleIds={clubView.shortlistedRoleIds}
                appliedRoleId={clubView.application?.role.id ?? null}
                onPick={(role) => { setRolePicker(false); void clubView.shortlistForRole(role) }}
                onClose={() => setRolePicker(false)}
              />
            )}
          </div>
        ) : (
        <>
        {readOnly && !isOwnProfile && (
          <button
            type="button"
            onClick={() => handleBack()}
            className="hidden items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors lg:flex"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="text-sm font-medium">{t('coachDashboard.back')}</span>
          </button>
        )}

        {/* Owner-only, with the /friends visitor exception (dedicated
            Connections page) — all other visitor /:section URLs scroll
            to their portfolio anchor. */}
        {!isLanding && (!readOnly || activeTab === 'friends') && (
          <button
            type="button"
            onClick={() => handleTabChange('profile')}
            className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="text-sm font-medium">
              {readOnly ? t('coachDashboard.backToProfile') : t('coachDashboard.backToDashboard')}
            </span>
          </button>
        )}

        {!readOnly && (
          <CategoryConfirmationBanner
            needsConfirmation={Boolean(profile.category_confirmation_needed)}
            onConfirm={() => setShowEditModal(true)}
          />
        )}

        {/* No recruiting-context chip on a coach's own profile (round 4):
            it scopes search results, so it lives on Community / Saved. */}

        <HeroIdentityCard
          // PlayerProfileShape requires position: string | null but
          // CoachProfileShape leaves it optional via Partial<Profile>.
          // The Hero never reads position for coaches (the role check
          // bypasses the player position render). Cast is safe.
          profile={profile as unknown as import('@/pages/PlayerDashboard').PlayerProfileShape}
          readOnly={readOnly}
          isOwnProfile={isOwnProfile}
          authProfileRole={authProfile?.role}
          currentClubLogo={currentClubLogo}
          onEdit={() => setShowEditModal(true)}
          onViewPublic={handleViewPublic}
          onMessage={handleSendMessage}
          sendingMessage={sendingMessage}
          onFriendsClick={handleFriendsClick}
          onReferencesClick={() => handleReferencesClick()}
          d2={d2}
          onViewAsClub={() => navigate(`/coaches/${profile.username ? profile.username : `id/${profile.id}`}?view=club`)}
          recruiterActions={
            viewAsClub
              ? { onShortlist: () => undefined, shortlisted: false, preview: true }
              : clubView.enabled
                ? {
                    // Shortlist per role: one open coach role → straight in; several → picker; none → default list.
                    onShortlist: () => {
                      if (clubView.roles.length === 0) void clubView.shortlistDefault()
                      else if (clubView.roles.length === 1) void clubView.shortlistForRole(clubView.roles[0])
                      else setRolePicker(true)
                    },
                    shortlisted: clubView.shortlisted,
                    busy: clubView.busy,
                  }
                : null
          }
          keyFacts={d2 ? (
            <div className="flex flex-col gap-3">
              <KeyFactsGrid facts={keyFacts.facts} onAction={readOnly ? undefined : () => setShowEditModal(true)} />
              {!readOnly && <p className="text-caption text-ink-2">{t('coachDashboard.keyFactsHint')}</p>}
            </div>
          ) : null}
        />
        {clubView.enabled && (
          <ShortlistRoleSheet
            open={rolePicker}
            roles={clubView.roles}
            shortlistedRoleIds={clubView.shortlistedRoleIds}
            appliedRoleId={clubView.application?.role.id ?? null}
            onPick={(role) => { setRolePicker(false); void clubView.shortlistForRole(role) }}
            onClose={() => setRolePicker(false)}
          />
        )}

        {/* ScoutingCard — visitor-only recruitment decision surface.
            Same placement + rationale as PlayerDashboard. */}
        {readOnly && !isOwnProfile && (
          <ScoutingCard
            profile={{
              id: profile.id,
              role: profile.role ?? null,
              full_name: profile.full_name ?? null,
              current_club: profile.current_club ?? null,
              current_world_club_id: profile.current_world_club_id ?? null,
              // Coaches don't have playing_category (player-only). Coach
              // fit (Phase 2C) reads coach_specialization + coaching
              // categories instead — passed below so a recruiter with an
              // active coach scope sees a Coach Fit chip here.
              playing_category: null,
              coach_specialization: (profile as { coach_specialization?: string | null }).coach_specialization ?? null,
              coaching_categories: (profile as { coaching_categories?: string[] | null }).coaching_categories ?? null,
              highlight_video_url: profile.highlight_video_url ?? null,
              full_game_video_count: profile.full_game_video_count ?? null,
              accepted_reference_count: profile.accepted_reference_count ?? null,
              is_verified: profile.is_verified ?? null,
              relocation_willingness: (profile as { relocation_willingness?: string | null }).relocation_willingness ?? null,
              relocation_countries_open: (profile as { relocation_countries_open?: number[] | null }).relocation_countries_open ?? null,
              relocation_countries_excluded: (profile as { relocation_countries_excluded?: number[] | null }).relocation_countries_excluded ?? null,
              level_target: (profile as { level_target?: string | null }).level_target ?? null,
              opportunity_preference: (profile as { opportunity_preference?: string | null }).opportunity_preference ?? null,
              available_from: (profile as { available_from?: string | null }).available_from ?? null,
              availability_duration: (profile as { availability_duration?: string | null }).availability_duration ?? null,
              base_country_id: (profile as { base_country_id?: number | null }).base_country_id ?? null,
              nationality_country_id: (profile as { nationality_country_id?: number | null }).nationality_country_id ?? null,
              last_active_at: profile.last_active_at ?? null,
              show_last_active: profile.show_last_active ?? null,
              open_to_play: null,
              open_to_coach: profile.open_to_coach ?? null,
              open_to_opportunities: profile.open_to_opportunities ?? null,
            }}
            onViewJourney={() => handleTabChange('journey')}
          />
        )}

        {readOnly && activeTab !== 'friends' ? (
          // ── PUBLIC PORTFOLIO ─────────────────────────────────────────
          // Same continuous-scroll visitor page as PlayerDashboard (see
          // its comment for the full rationale). Coach media is
          // gallery-only (showVideo=false), matching the coach section
          // behavior. /friends stays the one dedicated sub-page.
          <div className="space-y-5 md:space-y-6">
            {/* Sticky quick-nav — chips mirror the section gates below. */}
            <PortfolioSectionNav
              hasPreviewBanner={readOnly && isOwnProfile}
              sections={[
                ...(((profile as Profile).career_entry_count ?? 0) > 0
                  ? [{ id: 'portfolio-journey', label: t('coachDashboard.sectionNav.career') }]
                  : []),
                ...(((profile as Profile).accepted_reference_count ?? 0) > 0
                  ? [{ id: 'community-references', label: t('coachDashboard.sectionNav.references') }]
                  : []),
                { id: 'portfolio-media', label: t('coachDashboard.sectionNav.media') },
                ...(((profile as Profile).accepted_friend_count ?? 0) > 0
                  ? [{ id: 'community-connections', label: t('coachDashboard.sectionNav.connections') }]
                  : []),
                { id: 'community-comments', label: t('coachDashboard.sectionNav.comments') },
                ...(((profile as Profile).post_count ?? 0) > 0
                  ? [{ id: 'community-posts', label: t('coachDashboard.sectionNav.posts') }]
                  : []),
              ]}
            />

            {Boolean((profile as Profile).bio?.trim()) && (
              <AboutMeCard bio={(profile as Profile).bio} readOnly />
            )}

            {((profile as Profile).career_entry_count ?? 0) > 0 && (
            <div id="portfolio-journey" className="scroll-mt-32 bg-white rounded-2xl shadow-sm">
              <div className="p-6 md:p-8">
                <JourneyTab
                  profileId={profile.id}
                  readOnly
                  variant="inline"
                  title={t('coachDashboard.careerHistory')}
                />
              </div>
            </div>
            )}

            {((profile as Profile).accepted_reference_count ?? 0) > 0 && (
            <div id="community-references" className="scroll-mt-32 bg-white rounded-2xl shadow-sm">
              <div className="p-6 md:p-8">
                <PublicReferencesSection
                  profileId={profile.id}
                  profileName={profile.full_name ?? profile.username ?? null}
                />
              </div>
            </div>
            )}

            <div id="portfolio-media" className="scroll-mt-32 bg-white rounded-2xl shadow-sm">
              <div className="p-6 md:p-8">
                <MediaTab
                  profileId={profile.id}
                  readOnly
                  showVideo={false}
                  showGallery={true}
                  viewerRole={authProfile?.role ?? null}
                  isOwnProfile={isOwnProfile}
                  highlightVisibility={(profile as Profile)?.highlight_visibility ?? 'public'}
                />
              </div>
            </div>

            {/* Gate the WRAPPER, not just the component: ConnectionsPreview
                self-collapses at 0, but the card shell would remain as a
                hollow white box (same class of bug as the other sections). */}
            {((profile as Profile).accepted_friend_count ?? 0) > 0 && (
            <div id="community-connections" className="scroll-mt-32 bg-white rounded-2xl shadow-sm">
              <div className="p-6 md:p-8">
                <ConnectionsPreview
                  profileId={profile.id}
                  profileFirstName={profile.full_name ?? profile.username ?? null}
                  totalConnections={profile.accepted_friend_count ?? 0}
                  isAuthenticated={Boolean(user)}
                  onSeeAll={() => handleTabChange('friends')}
                />
              </div>
            </div>
            )}

            <div id="community-comments" className="scroll-mt-32 bg-white rounded-2xl shadow-sm">
              <div className="p-6 md:p-8">
                <CommentsTab
                  profileId={profile.id}
                  highlightedCommentIds={highlightedComments}
                  profileRole={profile.role}
                />
              </div>
            </div>

            {((profile as Profile).post_count ?? 0) > 0 && (
            <div id="community-posts" className="scroll-mt-32 bg-white rounded-2xl shadow-sm">
              <div className="p-6 md:p-8">
                <ProfilePostsTab profileId={profile.id} readOnly />
              </div>
            </div>
            )}
          </div>
        ) : (
          <div id="profile-tab-content" className="bg-white rounded-2xl shadow-sm scroll-mt-24">
            <div className="p-6 md:p-8 min-h-screen">
              {activeTab === 'journey' && (
                <div className="animate-fade-in">
                  <JourneyTab
                    profileId={profile.id}
                    readOnly={readOnly}
                    {...(readOnly ? { variant: 'inline' as const, title: t('coachDashboard.careerHistory') } : {})}
                  />
                </div>
              )}

              {activeTab === 'media' && (
                <div className="animate-fade-in">
                  <MediaTab
                    profileId={profile.id}
                    readOnly={readOnly}
                    showVideo={false}
                    showGallery={true}
                    viewerRole={authProfile?.role ?? null}
                    isOwnProfile={!readOnly || isOwnProfile}
                    highlightVisibility={(profile as Profile)?.highlight_visibility ?? 'public'}
                  />
                </div>
              )}

              {activeTab === 'friends' && (
                <div id="visitor-section-friends" className="animate-fade-in">
                  {readOnly && !user ? (
                    // Anonymous visitors never see the full graph
                    // (reconciled Connections design — same as Player).
                    <div className="flex flex-col items-start gap-3 rounded-xl border border-gray-100 bg-gray-50 p-6">
                      <p className="text-sm text-gray-600">
                        {t('coachDashboard.signInToSeeConnections', { name: profile.full_name ?? t('coachDashboard.thisMember') })}
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate(signInPath(location.pathname + location.search))}
                        className="rounded-lg bg-hockia-primary px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                      >
                        {t('coachDashboard.signIn')}
                      </button>
                    </div>
                  ) : readOnly ? (
                    <PublicConnectionsPage
                      profileId={profile.id}
                      profileName={profile.full_name ?? profile.username ?? null}
                    />
                  ) : (
                    <FriendsTab
                      profileId={profile.id}
                      readOnly={readOnly}
                      profileRole={profile.role}
                      hideReferences
                    />
                  )}
                </div>
              )}

              {activeTab === 'comments' && (
                <div id="visitor-section-comments" className="animate-fade-in">
                  <CommentsTab
                    profileId={profile.id}
                    highlightedCommentIds={highlightedComments}
                    profileRole={profile.role}
                  />
                </div>
              )}

              {activeTab === 'references' && !readOnly && (
                <div className="animate-fade-in">
                  <ReferencesTab
                    profileId={profile.id}
                    readOnly={readOnly}
                    profileRole={profile.role}
                  />
                </div>
              )}

              {activeTab === 'references' && readOnly && (
                <div className="animate-fade-in">
                  <PublicReferencesSection
                    profileId={profile.id}
                    profileName={profile.full_name ?? profile.username ?? null}
                  />
                </div>
              )}

              {activeTab === 'community' && (
                // Coach Community Hub for owners; Public view for
                // visitors. Same surface shape as Player.
                <div className="animate-fade-in">
                  {readOnly ? (
                    <PublicCommunityView
                      profile={profile as Pick<Profile, 'id' | 'role' | 'full_name' | 'username' | 'accepted_friend_count' | 'accepted_reference_count' | 'post_count'>}
                    />
                  ) : (
                    <CoachCommunityHub
                      profile={profile as Pick<Profile, 'id' | 'role' | 'full_name' | 'username' | 'accepted_friend_count' | 'accepted_reference_count' | 'post_count'>}
                      highlightedCommentIds={highlightedComments}
                    />
                  )}
                </div>
              )}

              {activeTab === 'posts' && (
                <div className="animate-fade-in">
                  <ProfilePostsTab profileId={profile.id} readOnly={readOnly} />
                </div>
              )}

              {activeTab === 'opportunities' && (
                <div className="animate-fade-in">
                  <OpportunitiesTab
                    profileId={profile.id}
                    readOnly={readOnly}
                    triggerCreate={triggerCreateVacancy}
                    onCreateTriggered={() => setTriggerCreateVacancy(false)}
                    initialOpportunityType="coach"
                  />
                </div>
              )}
            </div>
          </div>
        )}
        </>
        )}
      </main>
        )}
      />

      <EditProfileModal
        isOpen={showEditModal && !editOnPhone}
        onClose={closeEdit}
        role={profile.role as 'player' | 'coach'}
        initialField={editField}
      />

      <SignInPromptModal
        isOpen={showSignInPrompt}
        onClose={() => setShowSignInPrompt(false)}
        title={t('coachDashboard.signInPrompt.title')}
        message={t('coachDashboard.signInPrompt.message')}
      />
    </div>
  )
}
