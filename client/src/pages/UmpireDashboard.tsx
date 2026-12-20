/**
 * UmpireDashboard — Phase F1 (tabbed)
 *
 * Umpires are a full HOCKIA citizen: same tabbed architecture as Player /
 * Coach / Club / Brand, but every tab is translated to officiating semantics
 * instead of copy-pasted.
 *
 * Tabs:
 *   - Profile      — Certification & Level, Bio, Languages
 *   - Officiating  — UmpireAppointmentsSection (Phase C content)
 *   - Gallery      — MediaTab gallery (shared gallery_photos table)
 *   - Friends      — FriendsTab (includes TrustedReferencesSection inside,
 *                    so umpires' peer references live here too)
 *   - Comments     — CommentsTab
 *   - Posts        — ProfilePostsTab
 *
 * Hero card + empty-state CTA sit ABOVE the tabs so credentials pills and
 * the "add credentials" nudge stay visible on every tab. Matches the
 * NextStepCard-above-tabs pattern other role dashboards use.
 *
 * Phase F2 will convert the Officiating tab into a richer Journey (mixed
 * appointments + milestones + panel inductions + certifications) via an
 * entry_type extension on umpire_appointments.
 */

import { useEffect, useMemo, useState } from 'react'
import ProfileTopBar from '@/components/dashboard/ProfileTopBar'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, MapPin, Calendar, Shield, Flag, Edit2, Eye, Languages as LanguagesIcon, Activity, MessageCircle, Award } from 'lucide-react'
import Header from '@/components/Header'
import {
  Avatar,
  Button,
  CategoryConfirmationBanner,
  CommentsTab,
  EditProfileModal,
  FriendsTab,
  FriendshipButton,
  PublicReferencesSection,
  PublicViewBanner,
  RoleBadge,
  ScrollableTabs,
  // PulseSection added below for the v5-plan dashboard hierarchy.
  TrustBadge,
  VerifiedBadge,
  DualNationalityDisplay,
  RecentlyConnectedCard,
  FreshnessCard,
  SearchAppearancesCard,
  WelcomeValueCard,
  ReferencesTab,
} from '@/components'
import { PulseSection } from '@/components/home/PulseSection'
import { useProfileFreshness } from '@/hooks/useProfileFreshness'
import { useSearchAppearances } from '@/hooks/useSearchAppearances'
import type { FreshnessNudge } from '@/lib/profileFreshness'
import { categoriesToDisplay } from '@/lib/hockeyCategories'
import UmpireAppointmentsSection from '@/components/UmpireAppointmentsSection'
import ProfileActionMenu from '@/components/ProfileActionMenu'
import ProfilePostsTab from '@/components/ProfilePostsTab'
import MediaTab from '@/components/MediaTab'
import UmpireProfileV2 from '@/components/profile/v2/UmpireProfileV2'
import { useEditProfileScreen } from '@/components/profile/mobile/useEditProfileScreen'
import PushStack, { type StackScreen } from '@/components/nav/PushStack'
import { memberLeaf, type MemberLeafId } from '@/components/profile/mobile/memberLeaf'
import { LEAF_FROM_PROFILE, useLeafNavigation } from '@/hooks/useLeafNavigation'
import { AboutSheet } from '@/components/profile/mobile/AboutSheet'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import SignInPromptModal from '@/components/SignInPromptModal'
import { useAuthStore } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import type { Profile } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useToastStore } from '@/lib/toast'
import { calculateAge, formatDateOfBirth } from '@/lib/utils'
import AvailabilityToggleStrip from '@/components/AvailabilityToggleStrip'
import { useReferenceFriendOptions } from '@/hooks/useReferenceFriendOptions'
import { useTrustedReferences } from '@/hooks/useTrustedReferences'
import { useTabDeepLinkScroll } from '@/hooks/useTabDeepLinkScroll'
import { getUmpireActivity } from '@/lib/umpireActivity'
import { trackReferenceBadgeClick } from '@/lib/analytics'
import ShareProfileButton from '@/components/profile/ShareProfileButton'
import { useProfileT } from '@/i18n/ns/profile'
import { placeText } from '@/i18n/countryNames'
import { umpireLevelLabel } from '@/lib/umpireLabels'

export type UmpireProfileShape =
  Partial<Profile> &
  // Server-computed age for visitor views (raw DOB is owner-only post
  // age-gate; the public page attaches this from get_profile_ages).
  { server_age?: number | null } &
  Pick<
    Profile,
    | 'id'
    | 'role'
    | 'full_name'
    | 'avatar_url'
    | 'base_location'
    | 'nationality'
    | 'nationality_country_id'
    | 'nationality2_country_id'
    | 'gender'
    | 'bio'
  >

interface UmpireDashboardProps {
  profileData?: UmpireProfileShape
  readOnly?: boolean
  /** True when an owner is viewing their own profile in readOnly "network
   * view" mode — renders the PublicViewBanner with a "Back to dashboard"
   * shortcut. Matches PlayerDashboard / CoachDashboard / ClubDashboard. */
  isOwnProfile?: boolean
}

type TabType = 'profile' | 'officiating' | 'gallery' | 'references' | 'friends' | 'comments' | 'posts'

const TAB_IDS: TabType[] = ['profile', 'officiating', 'gallery', 'references', 'friends', 'comments', 'posts']

function isTabType(value: string | null): value is TabType {
  return !!value && (TAB_IDS as string[]).includes(value)
}

/** Section words the other roles use, so a shared link opens the umpire's own screen. */
const SECTION_ALIASES: Record<string, TabType> = { journey: 'officiating', media: 'gallery', community: 'friends', connections: 'friends' }

function resolveTab(value: string | null | undefined): TabType | null {
  if (!value) return null
  const tab = SECTION_ALIASES[value] ?? value
  return isTabType(tab) ? tab : null
}

function specializationLabel(value: string | null | undefined, t: ReturnType<typeof useProfileT>): string | null {
  if (!value) return null
  if (value === 'both') return t('umpireDashboard.specialization.both')
  if (value === 'outdoor') return t('umpireDashboard.specialization.outdoor')
  if (value === 'indoor') return t('umpireDashboard.specialization.indoor')
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export default function UmpireDashboard({
  profileData,
  readOnly = false,
  isOwnProfile = false,
}: UmpireDashboardProps) {
  const { user, profile: authProfile } = useAuthStore()
  const profile = (profileData ?? authProfile) as UmpireProfileShape | null
  const navigate = useNavigate()
  const { addToast } = useToastStore()
  const t = useProfileT()
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const [searchParams, setSearchParams] = useSearchParams()
  const [showEditModal, setShowEditModal] = useState(false)
  // About opens in place over the profile on phones (design spec 2026-12-13).
  const [aboutOpen, setAboutOpen] = useState(false)
  const [sendingMessage, setSendingMessage] = useState(false)

  // ?action=edit (Home cards) opens the editor, and &field=level (the menu's
  // "Level and federation") opens it there. Owner only. The URL is cleaned so
  // the same row works again and a refresh does not reopen it.
  const [editField, setEditField] = useState<'level' | 'federation' | 'category' | null>(null)
  const openEditAt = (field: 'level' | 'federation' | 'category') => { setEditField(field); setShowEditModal(true) }
  useEffect(() => {
    if (readOnly || searchParams.get('action') !== 'edit') return
    setEditField(searchParams.get('field') === 'level' ? 'level' : null)
    setShowEditModal(true)
    const next = new URLSearchParams(searchParams)
    next.delete('action')
    next.delete('field')
    setSearchParams(next, { replace: true })
  }, [readOnly, searchParams, setSearchParams])
  const [showSignInPrompt, setShowSignInPrompt] = useState(false)

  // Tab state, synced with ?tab= query param so notification deep-links
  // (e.g., .../dashboard/profile?tab=friends) land on the right tab.
  const tabParam = searchParams.get('tab')
  const activeTab: TabType = resolveTab(tabParam) ?? 'profile'
  // The menu and emails link to /dashboard/profile/<section>, as for the other roles.
  const { section: sectionFromRoute } = useParams<{ section?: string }>()

  // Deep-link scroll for ?tab=X notification URLs. On the phone each section is
  // a screen of its own that opens at the top.
  useTabDeepLinkScroll({ activeTab, tabParam: isPhone ? null : tabParam })

  // ?add=match (Hockia AI "Add my latest match") opens the Add editor once,
  // then leaves the URL so a refresh doesn't reopen it.
  const [startAdding] = useState(() => !readOnly && searchParams.get('add') === 'match')
  useEffect(() => {
    if (!searchParams.has('add')) return
    const next = new URLSearchParams(searchParams)
    next.delete('add')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const handleTabChange = (tab: TabType) => {
    const next = new URLSearchParams(searchParams)
    if (isPhone) {
      for (const key of ['section', 'ask', 'action', 'tab']) next.delete(key)
      if (tab === 'profile') { setSearchParams(next, { replace: true }); return }
      next.set('tab', tab)
      // A push, so Back (the bar, the swipe and Android's) returns to the profile.
      setSearchParams(next, { state: LEAF_FROM_PROFILE })
      return
    }
    next.set('tab', tab)
    setSearchParams(next, { replace: true })
  }

  const phoneSection = isPhone && activeTab !== 'profile' ? activeTab : null
  const leafNav = useLeafNavigation({
    open: phoneSection !== null,
    pending: Boolean(sectionFromRoute),
    toProfile: () => handleTabChange('profile'),
  })


  // Handler for FreshnessCard nudges — same dispatch shape as Player/Coach
  // dashboards, routes to the relevant tab or edit modal.
  const handleFreshnessAction = (nudge: FreshnessNudge) => {
    if (nudge.action.type === 'edit-profile') {
      setShowEditModal(true)
    } else if (nudge.action.type === 'tab') {
      handleTabChange(nudge.action.tab as TabType)
    }
  }

  const handleSendMessage = async () => {
    if (!user) {
      setShowSignInPrompt(true)
      return
    }
    if (!profile) return
    if (user.id === profile.id) {
      addToast(t('umpireDashboard.errors.messageSelf'), 'error')
      return
    }

    setSendingMessage(true)
    try {
      const { data: existingConv, error: fetchError } = await supabase
        .from('conversations')
        .select('id')
        .or(
          `and(participant_one_id.eq.${user.id},participant_two_id.eq.${profile.id}),and(participant_one_id.eq.${profile.id},participant_two_id.eq.${user.id})`
        )
        .maybeSingle()

      if (fetchError) throw fetchError

      if (existingConv?.id) {
        navigate(`/messages?conversation=${existingConv.id}`)
      } else {
        navigate(`/messages?new=${profile.id}`, { state: { messageOrigin: 'Profile' } })
      }
    } catch (error) {
      logger.error('Error starting conversation:', error)
      addToast(t('umpireDashboard.errors.startConversation'), 'error')
    } finally {
      setSendingMessage(false)
    }
  }


  // Freshness nudges (owner only — no value in showing "your bio is stale" to
  // visitors). Umpire surfaces 'bio-stale' today; more nudges land as
  // umpire-specific freshness signals get added.
  const { nudge: freshnessNudge } = useProfileFreshness({
    role: 'umpire',
    profileId: readOnly ? null : profile?.id ?? null,
  })
  // Search appearances (owner only) — last 7 days aggregate. Same data hook
  // used by Player and Coach dashboards.
  const { summary: searchAppearances } = useSearchAppearances({
    profileId: readOnly ? null : profile?.id ?? null,
  })

  // Phase 3 — RecentlyConnectedCard data (owner-only).
  const nudgeOwnerId = readOnly ? null : profile?.id ?? null
  const { friendOptions: nudgeFriendOptions } = useReferenceFriendOptions(nudgeOwnerId)
  const { acceptedReferences: nudgeAccepted, pendingReferences: nudgePending } = useTrustedReferences(
    nudgeOwnerId ?? '',
  )
  const nudgeExcludeIds = useMemo(
    () =>
      new Set([
        ...nudgeAccepted.map((r) => r.profile?.id).filter((id): id is string => Boolean(id)),
        ...nudgePending.map((r) => r.profile?.id).filter((id): id is string => Boolean(id)),
      ]),
    [nudgeAccepted, nudgePending],
  )
  const nudgeAcceptedFloor = nudgeAccepted.length + nudgePending.length

  useEffect(() => {
    document.title = profile?.full_name
      ? t('umpireDashboard.documentTitle.named', { name: profile.full_name })
      : t('umpireDashboard.documentTitle.anonymous')
  }, [profile?.full_name, t])

  // Edit profile: a pushed screen on the phone, the dialog on desktop.
  const closeEdit = () => { setShowEditModal(false); setEditField(null) }
  const editOnPhone = isPhone && !readOnly
  const editScreen = useEditProfileScreen({ open: showEditModal && editOnPhone, role: 'umpire', field: editField, onClose: closeEdit })

  if (!profile) return null

  if (sectionFromRoute) {
    const next = new URLSearchParams(searchParams)
    const tab = resolveTab(sectionFromRoute)
    if (tab && tab !== 'profile') next.set('tab', tab)
    const qs = next.toString()
    return <Navigate to={`/dashboard/profile${qs ? `?${qs}` : ''}`} replace />
  }
  if (isPhone && !readOnly && activeTab === 'friends' && searchParams.get('section') === 'incoming') {
    return <Navigate to="/inbox/requests" replace />
  }

  const isLanding = isPhone || activeTab === 'profile'
  const stackTop: StackScreen | null = (() => {
    if (editScreen) return editScreen
    if (!phoneSection) return null
    const { back, swipe } = leafNav
    if (phoneSection === 'officiating') {
      return { key: 'officiating', depth: 1, back, swipe, node: (
        <UmpireAppointmentsSection
          userId={profile.id}
          readOnly={readOnly}
          isOwnProfile={isOwnProfile}
          startAdding={!readOnly && searchParams.get('add') === 'match'}
          leaf={{ title: t('umpireProfileV2.matches.title'), onBack: back }}
        />
      ) }
    }
    const leaf: MemberLeafId = phoneSection === 'gallery' ? (readOnly ? 'gallery' : 'manage-photos') : phoneSection
    return memberLeaf(leaf, { profile: profile as Profile, mode: readOnly ? 'public' : 'own', back, swipe })
  })()

  const initials = profile.full_name
    ? profile.full_name.split(' ').map(n => n[0]).join('').slice(0, 2)
    : '?'

  // Visitors get server-computed age; the raw-DOB display below is
  // owner-only by construction (only profiles_self carries date_of_birth).
  const age = profile.server_age ?? (profile.date_of_birth ? calculateAge(profile.date_of_birth) : null)
  const dobDisplay = profile.date_of_birth ? formatDateOfBirth(profile.date_of_birth) : null
  const specLabel = specializationLabel(profile.officiating_specialization, t)
  const hasCertification =
    profile.umpire_level || profile.federation || profile.umpire_since || specLabel
  const hasLanguages = profile.languages && profile.languages.length > 0
  const hasBio = Boolean(profile.bio?.trim())

  const tabs: { id: TabType; label: string }[] = [
    { id: 'profile', label: t('umpireDashboard.tabs.profile') },
    { id: 'officiating', label: t('umpireDashboard.tabs.officiating') },
    { id: 'gallery', label: t('umpireDashboard.tabs.gallery') },
    { id: 'references', label: t('umpireDashboard.tabs.references') },
    { id: 'friends', label: t('umpireDashboard.tabs.friends') },
    { id: 'comments', label: t('umpireDashboard.tabs.comments') },
    { id: 'posts', label: t('umpireDashboard.tabs.posts') },
  ]

  return (
    <div className={`min-h-screen ${isLanding ? 'bg-white' : 'bg-gray-50'}`}>
      <Header mobileHidden={!readOnly || isPhone} />
      {readOnly && isOwnProfile && <PublicViewBanner compactOnPhone />}
      <PushStack
        enabled={isPhone}
        top={stackTop}
        base={(
      <main className={`${isLanding ? 'max-w-7xl' : 'max-w-4xl'} mx-auto px-4 sm:px-6 ${isLanding ? 'pt-0' : readOnly ? 'pt-24' : 'pt-[calc(env(safe-area-inset-top)+0.75rem)]'} lg:pt-24 pb-12`}>
        {isLanding ? (
          // Profile v2 — umpire, phone (Figma PR23 / PR25 empty state).
          <div className="-mx-4 sm:-mx-6">
            {!readOnly && isPhone && <AboutSheet open={aboutOpen} onClose={() => setAboutOpen(false)} />}
            {!readOnly && Boolean(profile.category_confirmation_needed) && (
              <div className="px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:pt-0">
                <CategoryConfirmationBanner needsConfirmation onConfirm={() => openEditAt('category')} />
              </div>
            )}
            <UmpireProfileV2
              profile={profile}
              readOnly={readOnly}
              isOwnProfile={isOwnProfile}
              onEdit={() => setShowEditModal(true)}
              onEditLevel={(field) => openEditAt(field)}
              onEditAbout={isPhone ? () => setAboutOpen(true) : undefined}
              onMessage={() => void handleSendMessage()}
              sendingMessage={sendingMessage}
              onViewPublic={() => navigate(`/umpires/id/${profile.id}?view=public`)}
              onOpenSection={(section) => handleTabChange(section)}
            />
          </div>
        ) : (
        <>
        {!readOnly && <ProfileTopBar />}
        {readOnly && (
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900 mb-6"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('umpireDashboard.back')}
          </button>
        )}

        {!readOnly && (
          <CategoryConfirmationBanner
            needsConfirmation={Boolean(profile.category_confirmation_needed)}
            onConfirm={() => setShowEditModal(true)}
          />
        )}

        {/* ── Hero card ── */}
        <div className="bg-white rounded-2xl shadow-sm p-5 md:p-8 animate-fade-in">
          <div className="flex flex-col md:flex-row md:items-center gap-5 md:gap-6">
            <Avatar
              src={profile.avatar_url}
              alt={profile.full_name ?? t('umpireDashboard.avatarAlt')}
              initials={initials}
              size="xl"
              // Above-the-fold LCP element on /umpires/id/:id
              loading="eager"
              fetchPriority="high"
              enablePreview
              previewTitle={profile.full_name ?? undefined}
              role="umpire"
            />
            <div className="flex-1 min-w-0">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-1">
                <h1 className="text-3xl md:text-4xl font-bold text-gray-900 flex items-center gap-2 flex-wrap">
                  <span>{profile.full_name}</span>
                  <VerifiedBadge
                    verified={profile.is_verified}
                    verifiedAt={profile.verified_at ?? null}
                  />
                </h1>
                {!readOnly ? (
                  <div className="flex items-center gap-2">
                    <ShareProfileButton profile={{ role: 'umpire', username: profile.username, id: profile.id }} />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigate(`/umpires/id/${profile.id}?view=public`)}
                      className="gap-1.5 whitespace-nowrap text-xs sm:text-sm px-2.5 sm:px-4"
                      title={t('umpireDashboard.networkView.hint')}
                    >
                      <Eye className="w-4 h-4 flex-shrink-0" />
                      <span className="hidden xs:inline">{t('umpireDashboard.networkView.label')}</span>
                      <span className="xs:hidden">{t('umpireDashboard.networkView.short')}</span>
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setShowEditModal(true)}
                      className="gap-1.5 whitespace-nowrap text-xs sm:text-sm px-2.5 sm:px-4"
                    >
                      <Edit2 className="w-4 h-4 flex-shrink-0" />
                      <span className="hidden xs:inline">{t('umpireDashboard.edit.label')}</span>
                      <span className="xs:hidden">{t('umpireDashboard.edit.short')}</span>
                    </Button>
                  </div>
                ) : isOwnProfile ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <ShareProfileButton profile={{ role: 'umpire', username: profile.username, id: profile.id }} />
                  </div>
                ) : !isOwnProfile ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <FriendshipButton profileId={profile.id} />
                    {authProfile?.role !== 'brand' && (
                      <button
                        type="button"
                        onClick={handleSendMessage}
                        disabled={sendingMessage}
                        className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-hockia-primary to-hockia-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-60"
                      >
                        {sendingMessage ? (
                          <>
                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            {t('umpireDashboard.message.sending')}
                          </>
                        ) : (
                          <>
                            <MessageCircle className="w-4 h-4" />
                            {t('umpireDashboard.message.send')}
                          </>
                        )}
                      </button>
                    )}
                    <ProfileActionMenu
                      targetId={profile.id}
                      targetName={profile.full_name ?? t('umpireDashboard.thisUmpire')}
                    />
                  </div>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <RoleBadge role="umpire" />
                {/* Phase 4 References UX Plan #1.5 — TrustBadge in umpire
                    header. Tap navigates to friends tab + scrolls to refs
                    (owner) or anchors to public-references (visitor). */}
                <TrustBadge
                  count={profile.accepted_reference_count ?? 0}
                  isOwner={!readOnly}
                  size="sm"
                  onClick={() => {
                    trackReferenceBadgeClick('umpire', profile.accepted_reference_count ?? 0)
                    if (!readOnly) {
                      const next = new URLSearchParams(searchParams)
                      next.set('tab', 'references')
                      next.delete('section')
                      setSearchParams(next, { replace: false })
                    } else {
                      document.getElementById('public-references')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                  }}
                />
                {profile.umpire_level && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface-grouped px-2.5 py-1 text-xs font-medium text-ink-2">
                    <Award className="w-3 h-3" />
                    {umpireLevelLabel(profile.umpire_level)}
                  </span>
                )}
                {profile.federation && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700">
                    <Flag className="w-3 h-3" />
                    {profile.federation}
                  </span>
                )}
                {profile.umpiring_categories && profile.umpiring_categories.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700">
                    {categoriesToDisplay(profile.umpiring_categories)}
                  </span>
                )}
                {(() => {
                  const activity = getUmpireActivity(profile.last_officiated_at)
                  if (!activity) return null
                  const colorClass =
                    activity.state === 'active'
                      ? 'bg-emerald-50 text-emerald-800'
                      : activity.state === 'recent'
                        ? 'bg-gray-100 text-gray-700'
                        : 'bg-gray-50 text-gray-500'
                  return (
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${colorClass}`}>
                      <Activity className="w-3 h-3" />
                      {activity.label}
                    </span>
                  )
                })()}
              </div>

              {!readOnly && (
                <div className="mt-4">
                  <AvailabilityToggleStrip role="umpire" />
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-gray-600">
                {(profile.nationality_country_id || profile.nationality) && (
                  <span className="inline-flex items-center gap-1.5">
                    <DualNationalityDisplay
                      primaryCountryId={profile.nationality_country_id}
                      secondaryCountryId={profile.nationality2_country_id}
                      fallbackText={profile.nationality}
                      className="text-gray-600"
                    />
                  </span>
                )}
                {profile.base_location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-gray-400" />
                    {placeText(profile.base_location)}
                  </span>
                )}
                {dobDisplay && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-gray-400" />
                    {dobDisplay}
                    {age !== null && <>{' '}<span className="text-gray-400">{t('umpireDashboard.ageShort', { age })}</span></>}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Owner-side hierarchy on UmpireDashboard:
              1. Pulse — "Since you last visited"
              2. Credentials CTA (when missing) — Umpire's primary action
                  surface; serves the same role as NextStepCard on other
                  dashboards
              3. ProfileSnapshot — chips of present signals
              4. FreshnessCard — recency nudge (matches Player/Coach order)
              5. RecentlyConnectedCard — gated on next step NOT being a
                  references / friends ask. Umpire's "next step" is
                  effectively credentials when missing, so suppress this
                  card until credentials are set.
              6. SearchAppearancesCard — informational only
            Visitor mode: just the public Snapshot (chips). */}
        {!readOnly ? (
          <>
            <WelcomeValueCard />
            <div className="mt-6">
              <PulseSection />
            </div>

            {!hasCertification && (
              <section className="mt-6 bg-hockia-soft/60 border border-hockia-primary/15 rounded-2xl p-5 md:p-6">
                <div className="flex items-start gap-4">
                  <div className="flex-shrink-0 w-10 h-10 rounded-full bg-hockia-soft flex items-center justify-center">
                    <Shield className="w-5 h-5 text-hockia-primary" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-base font-semibold text-gray-900 mb-1">
                      {t('umpireDashboard.credentials.title')}
                    </h3>
                    <p className="text-sm text-gray-700 mb-3">
                      {t('umpireDashboard.credentials.body')}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowEditModal(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-hockia-primary to-hockia-secondary text-white text-sm font-medium hover:opacity-90 transition-opacity"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      {t('umpireDashboard.credentials.add')}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Owner-mode ProfileSnapshot removed 2026-05-08 — duplicate of
                NextStepCard's progress story. Public-mode preserved below. */}

            <div className="mt-6">
              <FreshnessCard nudge={freshnessNudge} onAction={handleFreshnessAction} />
            </div>

            {nudgeOwnerId && hasCertification && (
              <div className="mt-6">
                <RecentlyConnectedCard
                  friendOptions={nudgeFriendOptions}
                  ownerProfileId={nudgeOwnerId}
                  excludeIds={nudgeExcludeIds}
                  acceptedReferenceCount={nudgeAcceptedFloor}
                  profileRole="umpire"
                  onAsk={(friendId) => {
                    const next = new URLSearchParams(searchParams)
                    next.set('tab', 'references')
                    next.set('ask', friendId)
                    next.delete('section')
                    setSearchParams(next, { replace: false })
                  }}
                />
              </div>
            )}

            {searchAppearances && searchAppearances.total > 0 && (
              <div className="mt-6">
                <SearchAppearancesCard
                  days={searchAppearances.days}
                  total={searchAppearances.total}
                  windowDays={7}
                />
              </div>
            )}
          </>
        ) : (
          // Visitor view: ProfileSnapshot removed — Network View v0 already
          // surfaces every signal it carried (Umpire level, Federation,
          // Specialization, Languages, References) in canonical locations:
          // the Certification & Level section, the inline Languages chips,
          // and PublicReferencesSection below. Mirrors the Player cleanup
          // shipped 2026-05-08.
          null
        )}

        {/* ── Tabs ── anchor on outer wrapper so deep-link scroll lands
             with the tab strip at the top of the viewport. */}
        <div id="profile-tab-content" className="mt-6 bg-white rounded-2xl shadow-sm animate-slide-in-up scroll-mt-4">
          {/* Tab Navigation — owner only.
              Network View v0: visitors get a single scrollable narrative
              instead of tabbed navigation. Owner mode keeps the tabs to
              manage each surface independently. */}
          {!readOnly && (
            <div className="border-b border-gray-200 overflow-x-auto">
              <ScrollableTabs
                tabs={tabs}
                activeTab={activeTab}
                onTabChange={handleTabChange}
                className="gap-8 px-6"
                activeClassName="border-hockia-primary text-hockia-primary"
                inactiveClassName="border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300"
              />
            </div>
          )}

          {/* min-h-screen guarantees the document is tall enough for
              useTabDeepLinkScroll's scrollIntoView({block:'start'}) to
              land the tab strip at the viewport top regardless of tab
              content length. 70vh wasn't enough on Friends. */}
          <div className="p-5 md:p-7 min-h-screen">
            {/* Profile section — always rendered for visitors (top of the
                Network View scroll); activeTab gate for owners. The Profile
                block already renders References, Gallery, and Posts inline
                for visitors, so those don't need separate sections. */}
            {/* The landing is Profile v2 now; visitors on a section still get this block. */}
            {readOnly && (
              <div className="space-y-10 animate-fade-in">
                {hasCertification ? (
                  <section>
                    <h2 className="text-2xl font-bold text-gray-900 mb-5 inline-flex items-center gap-2">
                      <Shield className="w-6 h-6 text-ink-2" />
                      {t('umpireDashboard.certification.title')}
                    </h2>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      {profile.umpire_level && (
                        <div>
                          <dt className="text-sm font-medium text-gray-500 mb-1">{t('umpireDashboard.certification.level')}</dt>
                          <dd className="text-gray-900 font-medium">{umpireLevelLabel(profile.umpire_level)}</dd>
                        </div>
                      )}
                      {profile.federation && (
                        <div>
                          <dt className="text-sm font-medium text-gray-500 mb-1">{t('umpireDashboard.certification.federation')}</dt>
                          <dd className="text-gray-900 font-medium">{profile.federation}</dd>
                        </div>
                      )}
                      {profile.umpire_since && (
                        <div>
                          <dt className="text-sm font-medium text-gray-500 mb-1">{t('umpireDashboard.certification.since')}</dt>
                          <dd className="text-gray-900 font-medium">{profile.umpire_since}</dd>
                        </div>
                      )}
                      {specLabel && (
                        <div>
                          <dt className="text-sm font-medium text-gray-500 mb-1">{t('umpireDashboard.certification.specialization')}</dt>
                          <dd className="text-gray-900 font-medium">{specLabel}</dd>
                        </div>
                      )}
                    </dl>
                  </section>
                ) : (
                  <section className="text-sm text-gray-500">
                    {t('umpireDashboard.certification.empty')}
                  </section>
                )}

                {/* Trusted References — visible on public/network view, since
                    credentials + peer vouching is the umpire's primary trust
                    spine. Matches Player's PublicReferencesSection placement. */}
                {readOnly && (
                  // Phase 4 References UX Plan #1.6 — TrustBadge scroll
                  // target. id + scroll-mt live on the section's own root
                  // so when PublicReferencesSection returns null (zero
                  // references), no empty wrapper is left behind to
                  // inflate the surrounding space-y gap.
                  <PublicReferencesSection
                    profileId={profile.id}
                    profileName={profile.full_name ?? null}
                  />
                )}

                {hasBio && (
                  <section>
                    <h2 className="text-2xl font-bold text-gray-900 mb-4">{t('umpireDashboard.about')}</h2>
                    <p className="text-gray-700 leading-relaxed whitespace-pre-line">{profile.bio}</p>
                  </section>
                )}

                {hasLanguages && (
                  <section>
                    <h2 className="text-2xl font-bold text-gray-900 mb-4 inline-flex items-center gap-2">
                      <LanguagesIcon className="w-6 h-6 text-gray-500" />
                      {t('umpireDashboard.languages')}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {profile.languages!.map((lang) => (
                        <span
                          key={lang}
                          className="inline-flex items-center rounded-full bg-gray-100 px-3 py-1 text-sm font-medium text-gray-700"
                        >
                          {lang}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {/* Gallery inline on public view — matches Player readOnly pattern. */}
                {readOnly && (
                  <section>
                    <MediaTab
                      profileId={profile.id}
                      readOnly
                      showVideo={false}
                      showGallery
                      isOwnProfile={isOwnProfile}
                      viewerRole="umpire"
                    />
                  </section>
                )}

                {/* Posts inline on public view — matches Player readOnly pattern. */}
                {readOnly && (
                  <section className="pt-6 border-t border-gray-200">
                    <h2 className="text-2xl font-bold text-gray-900 mb-4">{t('umpireDashboard.posts')}</h2>
                    <ProfilePostsTab profileId={profile.id} readOnly />
                  </section>
                )}
              </div>
            )}

            {/* Officiating — always for visitors. Appointments / record
                are core to the umpire's trust spine, distinct from any
                content rendered inline in the Profile section. */}
            {(activeTab === 'officiating' || readOnly) && (
              <div
                id="visitor-section-officiating"
                className={readOnly ? 'mt-12 pt-10 border-t border-gray-200 animate-fade-in' : 'animate-fade-in'}
              >
                {/* UmpireAppointmentsSection already renders its own card styling
                    (mt-6 bg-white rounded-2xl shadow-sm). Wrapping here would
                    double the chrome, so we let it stand on its own. The
                    outer tab panel already provides the container. */}
                <UmpireAppointmentsSection
                  userId={profile.id}
                  readOnly={readOnly}
                  isOwnProfile={isOwnProfile}
                  startAdding={startAdding}
                />
              </div>
            )}

            {/* Gallery — owner only as a separate tab. Visitors get
                Gallery rendered inline within the Profile section above
                (the `readOnly && <MediaTab showGallery />` block).
                Rendering here too would double up the gallery surface. */}
            {activeTab === 'gallery' && !readOnly && (
              <div className="animate-fade-in">
                <MediaTab
                  profileId={profile.id}
                  readOnly={readOnly}
                  showVideo={false}
                  showGallery
                  isOwnProfile={isOwnProfile}
                  viewerRole="umpire"
                />
              </div>
            )}

            {/* References — owner only. Visitors see PublicReferencesSection
                inline within the Profile section above. */}
            {activeTab === 'references' && !readOnly && (
              <div className="animate-fade-in">
                <ReferencesTab
                  profileId={profile.id}
                  readOnly={readOnly}
                  profileRole="umpire"
                />
              </div>
            )}

            {/* Friends/Connections — always for visitors. */}
            {(activeTab === 'friends' || readOnly) && (
              <div
                id="visitor-section-friends"
                className={readOnly ? 'mt-12 pt-10 border-t border-gray-200 animate-fade-in' : 'animate-fade-in'}
              >
                <FriendsTab
                  profileId={profile.id}
                  readOnly={readOnly}
                  profileRole="umpire"
                  hideReferences
                />
              </div>
            )}

            {/* Comments — always for visitors. */}
            {(activeTab === 'comments' || readOnly) && (
              <div
                id="visitor-section-comments"
                className={readOnly ? 'mt-12 pt-10 border-t border-gray-200 animate-fade-in' : 'animate-fade-in'}
              >
                <CommentsTab profileId={profile.id} profileRole="umpire" />
              </div>
            )}

            {/* Posts — owner only. Visitors get Posts inline at the
                bottom of the Profile section above. */}
            {activeTab === 'posts' && !readOnly && (
              <div className="animate-fade-in">
                <ProfilePostsTab profileId={profile.id} readOnly={readOnly} />
              </div>
            )}
          </div>
        </div>
        </>
        )}
      </main>
        )}
      />

      {!readOnly && (
        <EditProfileModal
          isOpen={showEditModal && !editOnPhone}
          onClose={closeEdit}
          role="umpire"
          initialField={editField}
        />
      )}

      <SignInPromptModal
        isOpen={showSignInPrompt}
        onClose={() => setShowSignInPrompt(false)}
        title={t('umpireDashboard.signInPrompt.title')}
        message={t('umpireDashboard.signInPrompt.message')}
      />
    </div>
  )
}
