import { safeVideoHref, videoLinkSite } from '@/lib/videoUrlValidator'
import { Suspense, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useCommonT } from '@/i18n/ns/common'
import { entryBehind, stepsBackTo } from '@/lib/returnTo'
import { ExternalLink, Lock, MessageCircle, MoreHorizontal, Target, UserRound } from 'lucide-react'
import ProfileActionMenu from '@/components/ProfileActionMenu'
import { GlassChip, RoleCover } from '@/components/opportunities/RoleCover'
import { CoverStatusBar } from '@/components/ui/CoverStatusBar'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { ProfileVideoTile } from '@/components/profile/mobile/ProfileVideoTile'
import { CareerRow, ReferenceCard } from '@/components/profile/mobile/ProfileLongScroll'
import { FitCard } from './FitCard'
import { LevelCard } from './LevelCard'
import { tClub } from '@/i18n/ns/club'
import { applicationRole, otherRoleTile, sideLine, type ApplicationRole } from '@/lib/applicationRole'
import { readApplicationRoles, readExtraRoles } from '@/lib/applicationRoleReads'
import { TwoRolesMark } from '@/components/roles/TwoRolesMark'
import { FactTile } from '@/components/profile/v2/ProfileSections'
import type { SecondRolePlayers } from '@/hooks/usePlayerLevels'
import { usePlayerLevel } from '@/hooks/usePlayerLevels'
import { DeclineSheet } from './DeclineSheet'
import { RoadToSigningCard } from './RoadToSigningCard'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { ConfirmSheet } from '@/components/ui/ConfirmSheet'
import { useApplicationRoad, useSigningActions } from '@/hooks/useSigning'
import { inviteRoleLabel } from '@/lib/invites'
import { clubRoadTag, closedApplicantTag, isOnRoad, offerDeclinedNote, roadHeaderLine, roadMainAction, roadMenu, roadSteps, roadWaitingLine, shortDayOf, type OfferDraft, type RoadMenuItem } from '@/lib/signing'
import { ApplicantPermitRows, FactRow } from '@/components/club/ApplicantPermitRows'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { useCountries } from '@/hooks/useCountries'
import { useProfileScrollData } from '@/hooks/useProfileScrollData'
import { useTrustedReferences } from '@/hooks/useTrustedReferences'
import { usePublisherOrganisation } from '@/hooks/usePublisherOrganisation'
import { coachSigningNeedsClub, coachSigningNeedsClubNote } from '@/lib/coachRoles'
import { cachedRoleApplicants, markRoleApplicantViewed, patchRoleApplicantStatus } from '@/hooks/useRoleApplicants'
import { UndoToast } from './UndoToast'
import { useReviewRun } from '@/lib/reviewRun'
import { midSentence } from '@/lib/midSentence'
import { holdDecision } from '@/lib/pendingDecisions'
import { applicationMovedOnMessage, withdrawnApplicationMessage, applicationNote, closedApplicationNote, isDecidableApplicationStatus } from '@/lib/applicationStatus'
import { useUndoToast } from '@/lib/undoToast'
import { getImageUrl } from '@/lib/imageUrl'
import { categoryToDisplay } from '@/lib/hockeyCategories'
import { specialistSkillLabel } from '@/lib/specialistSkills'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { canOpenLinkedDecline, DECLINE_DEEP_LINK_PARAM, DECLINE_DEEP_LINK_REASON, wantsDeclineSheet, daysLeftLabel, daysLeftToReply, decisionToast, DEFAULT_EXPIRY_DAYS, fitRows, fitTarget, isClubReplyUrgent, playerPositionsLine, type FitComponents, type FitState } from '@/lib/clubRecruiting'
import { cn } from '@/lib/utils'
import { flagForCountryName } from '@/lib/careerCopy'
import { profileVideoTotal } from '@/hooks/useProfileVideoTotal'
import { MENU_ICON_CLASS } from '@/lib/report'
import { nationalityCountries } from '@/lib/nationality'
import { fitChipLabel, fitOrNull } from '@/lib/clubRecruiting'
import { FitBadge } from '@/components/ui/FitBadge'
import { EuBadge, NationalityPills } from '@/components/ui/NationalityBadges'
import type { Json } from '@/lib/database.types'
import { useRecruitingT } from '@/i18n/ns/recruiting'
import { countryLabel, placeText } from '@/i18n/countryNames'
import { lazyWithRetry } from '@/lib/lazyWithRetry'

// D4.2 / D4.4 sheets: their own chunks, loaded when the club opens one.
const OfferSheet = lazyWithRetry(() => import('./OfferSheet'))
const MarkSignedSheet = lazyWithRetry(() => import('./MarkSignedSheet'))

const HERO_HEIGHT = 360

const MENU_LABEL_KEY = {
  mark_signed: 'applicantReview.menu.markSigned',
  decline: 'applicantReview.menu.decline',
  withdraw_offer: 'applicantReview.menu.withdrawOffer',
  undo_signing: 'applicantReview.menu.undoSigning',
} as const satisfies Record<RoadMenuItem, string>

/**
 * Applicant review (Figma 04 Club 326:319 / scrolled 327:318; DEV NOTEs
 * 327:563 · 327:570). Club-only: the fit card lists compute_club_fit's four
 * components as plain checks and names the missing side for Level instead
 * of showing 0%. Opening the review records the view (record_application_view).
 * The decision bar writes opportunity_applications.status; every decision is
 * held for the Undo window (lib/pendingDecisions) and the club goes back to
 * Applicants with "<Name> shortlisted · Undo".
 *
 * D4 (Figma 390:3 / 390:249 / 390:647; DEV NOTES 391:23 · 391:28 · 391:36):
 * from Shortlist on, a five-step road to signing replaces the decision bar
 * with "…" · Message · the next step (Make an offer → Edit offer → Mark as
 * signed). "…" holds Not moving forward (the Decline sheet), Mark as signed
 * without an offer, Withdraw offer and Undo signing, as the server allows.
 */
/** Keyboard decisions for the desktop master-detail (S / M / D). */
export interface ReviewActions { shortlist: () => void; maybe: () => void; decline: () => void }

interface Props {
  roleId: string
  applicationId: string
  /** 'pane' = the detail side of the desktop applicants page (Figma D4
   *  195:987): photo 300×380 beside the name, nationalities + EU, fit, inline
   *  Decline / Maybe / Shortlist, then the same sections. Same logic, same
   *  undo toast; after a decision the page moves on instead of going back. */
  layout?: 'screen' | 'pane'
  /** Pane only: a decision was taken (the page selects the next applicant). */
  onDecided?: (status: string) => void
  /** Pane only: S / M / D from the page's keyboard handler. */
  actionsRef?: MutableRefObject<ReviewActions | null>
}

type Person = {
  id: string; full_name: string | null; avatar_url: string | null; role: string | null; position: string | null; secondary_position: string | null
  nationality_country_id: number | null; nationality2_country_id: number | null; base_location: string | null; coaching_categories: string[] | null; playing_category: string | null
  gender: string | null; last_active_at: string | null; current_club: string | null; current_world_club_id: string | null; specialist_skills: string[] | null
  highlight_video_url?: string | null
  coach_specialization?: string | null; coach_specialization_custom?: string | null; coach_other_specializations?: string[] | null
}
type Review = {
  status: string; appliedAt: string | null; metadata: Record<string, unknown>
  person: Person; age: number | null; roleGender: string | null; roleKind: string | null; expiryDays: number
  fit: { state: FitState; components: FitComponents } | null
  /** Two roles: the side applied with, whether it is still theirs, the other role. `person` already follows that side. */
  asRole: ApplicationRole | null
  playerClub: { name: string; crest: string | null; leagueBanded: boolean } | null
  clubLeagueBanded: boolean
}

// Dates read day first app-wide ("2 Oct"), the one format the signing road uses.
const monthDay = (iso: string | null) => shortDayOf(iso)

export default function ApplicantReviewScreen({ roleId, applicationId, layout = 'screen', onDecided, actionsRef }: Props) {
  const t = useRecruitingT()
  const tCommon = useCommonT()
  const pane = layout === 'pane'
  const navigate = useNavigate()
  const location = useLocation()
  const club = useAuthStore((s) => s.profile)
  const user = useAuthStore((s) => s.user)
  const addToast = useToastStore((s) => s.addToast)
  const showUndo = useUndoToast((s) => s.show)
  const { countries } = useCountries()
  const [review, setReview] = useState<Review | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [declining, setDeclining] = useState(false)
  // B2: "Decline with a kind note" in the Last call email (?decline=1).
  const [searchParams, setSearchParams] = useSearchParams()
  const [linkedDeclineReason, setLinkedDeclineReason] = useState<string | null>(null)
  const declineLinkHandled = useRef(false)
  const coverRef = useRef<HTMLDivElement>(null)
  const [sheet, setSheet] = useState<'offer' | 'sign' | 'menu' | null>(null)
  const [confirm, setConfirm] = useState<'withdraw_offer' | 'undo_signing' | null>(null)
  const signing = useSigningActions()

  const playerId = review?.person.id ?? null
  const scroll = useProfileScrollData(playerId, Boolean(playerId))
  // Level played: the highest league and the national team, above everything else a recruiter reads.
  // A coach who applied to play: the level is the league of the club of their player role.
  const secondRolePlayer = useMemo<SecondRolePlayers | undefined>(() => {
    const a = review?.asRole
    return a?.sentWithSecond && a.side.role === 'player' && playerId ? new Map([[playerId, { playingCategory: a.side.playingCategory, clubId: a.side.clubId, clubName: a.side.clubName }]]) : undefined
  }, [review?.asRole, playerId])
  const { level, loading: levelLoading } = usePlayerLevel(playerId, Boolean(playerId), secondRolePlayer)
  const { acceptedReferences } = useTrustedReferences(playerId ?? '')

  useEffect(() => {
    if (!club?.id) return
    let cancelled = false
    void (async () => {
      // The role the application was sent with is asked together with the application: no extra wait.
      const [{ data: app, error: appErr }, sentRows] = await Promise.all([supabase
        .from('opportunity_applications')
        .select(`status, applied_at, metadata, opportunity_id,
          applicant:applicant_id ( id, full_name, avatar_url, role, position, secondary_position, nationality_country_id, nationality2_country_id, base_location, playing_category, coaching_categories, gender, last_active_at, current_club, current_world_club_id, specialist_skills, highlight_video_url, coach_specialization, coach_specialization_custom, coach_other_specializations )`)
        .eq('id', applicationId)
        .maybeSingle(), readApplicationRoles([applicationId])])
      if (cancelled) return
      const row = app as unknown as { status: string; applied_at: string | null; metadata: unknown; opportunity_id: string; applicant: Person | null } | null
      if (appErr || !row?.applicant || row.opportunity_id !== roleId) { setError(t('applicantReview.errors.unavailable')); return }
      // Opening the review records the view (drops "New" on Applicants).
      void supabase.rpc('record_application_view', { p_application_id: applicationId }).then(({ error: e }) => { if (e) logger.warn('record_application_view failed', e) })
      markRoleApplicantViewed(roleId, applicationId)

      // Everything about an application follows the role it was sent with
      // (the kind of the opportunity), never profiles.role: two-roles-spec 8b.
      const profile = row.applicant
      const sent = sentRows[0] ?? null
      // The second role of the person (mark and tile) is asked with the rest, below.
      const sentRole = applicationRole({ profile, sent })
      const side = sentRole?.sentWithSecond ? sentRole.side : null
      const person: Person = side
        ? { ...profile, role: side.role, position: side.position, secondary_position: side.secondaryPosition, playing_category: side.playingCategory,
            coaching_categories: side.coachingCategories, coach_specialization: side.coachSpecialization, coach_specialization_custom: side.coachSpecializationCustom,
            coach_other_specializations: side.coachOtherSpecializations, current_club: side.clubName, current_world_club_id: side.clubId }
        : profile
      const [{ data: role }, { data: ages }, { data: settings }, { data: wc }, clubLeagues, extraRows] = await Promise.all([
        supabase.from('opportunities').select('gender, club_id, opportunity_type').eq('id', roleId).maybeSingle(),
        supabase.rpc('get_profile_ages', { p_ids: [person.id] }),
        supabase.from('application_response_settings').select('expiry_days').limit(1).maybeSingle(),
        person.current_world_club_id
          ? supabase.from('world_clubs').select('club_name, avatar_url, men_league_id, women_league_id').eq('id', person.current_world_club_id).maybeSingle()
          : Promise.resolve({ data: null }),
        (async () => {
          // The publisher's level = the league of their current club (what
          // compute_club_fit bands by) plus a club account's own league ids;
          // a coach who recruits has only the former.
          const own = club.current_world_club_id
            ? ((await supabase.from('world_clubs').select('men_league_id, women_league_id').eq('id', club.current_world_club_id).maybeSingle()).data as { men_league_id: number | null; women_league_id: number | null } | null)
            : null
          const ids = [own?.men_league_id, own?.women_league_id, club.mens_league_id, club.womens_league_id].filter((x, i, a): x is number => typeof x === 'number' && a.indexOf(x) === i)
          return ids.length ? supabase.from('world_leagues').select('id, level_band_global').in('id', ids) : { data: [] }
        })(),
        readExtraRoles([profile.id]),
      ])
      if (cancelled) return
      let asRole = applicationRole({ profile, sent, extra: extraRows[0] })
      if (asRole?.sentWithSecond && asRole.other && !asRole.other.clubName && asRole.other.clubId) {
        // "Coaches at {club}" on the tile of the main role: its linked club's name.
        const { data: mainClub } = await supabase.from('world_clubs').select('club_name').eq('id', asRole.other.clubId).maybeSingle()
        if (cancelled) return
        asRole = { ...asRole, other: { ...asRole.other, clubName: (mainClub as { club_name: string | null } | null)?.club_name ?? null } }
      }
      const roleGender = (role as { gender: string | null } | null)?.gender ?? null
      const roleKind = (role as { opportunity_type: string | null } | null)?.opportunity_type ?? null
      // A withdrawn application is read-only for the record: no fit for it.
      // Nor for a role the person removed after applying: its facts are no longer theirs to compare.
      const target = row.status === 'withdrawn' || asRole?.isLive === false ? null : fitTarget(roleGender)
      const { data: fitData } = target
        ? await supabase.rpc('compute_club_fit', { p_owner_id: club.id, p_player_id: person.id, p_target: target, p_region: null as unknown as string, p_opportunity_id: roleId })
        : { data: null }
      const w = wc as { club_name: string; avatar_url: string | null; men_league_id: number | null; women_league_id: number | null } | null
      let playerBanded = false
      if (w) {
        const ids = [w.men_league_id, w.women_league_id].filter((x): x is number => typeof x === 'number')
        if (ids.length) {
          const { data: lg } = await supabase.from('world_leagues').select('level_band_global').in('id', ids)
          playerBanded = ((lg ?? []) as { level_band_global: number | null }[]).some((l) => l.level_band_global !== null)
        }
      }
      if (cancelled) return
      const fitRow = fitOrNull((fitData as { state: FitState; components: FitComponents }[] | null)?.[0])
      setReview({
        status: row.status,
        appliedAt: row.applied_at,
        metadata: row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) ? (row.metadata as Record<string, unknown>) : {},
        person,
        age: ((ages ?? []) as { age: number }[])[0]?.age ?? null,
        roleGender,
        roleKind,
        expiryDays: (settings as { expiry_days?: number } | null)?.expiry_days ?? DEFAULT_EXPIRY_DAYS,
        fit: fitRow ? { state: fitRow.state, components: fitRow.components } : null,
        asRole,
        playerClub: w ? { name: w.club_name, crest: w.avatar_url, leagueBanded: playerBanded } : person.current_club ? { name: person.current_club, crest: null, leagueBanded: false } : null,
        clubLeagueBanded: ((clubLeagues.data ?? []) as { level_band_global: number | null }[]).some((l) => l.level_band_global !== null),
      })
    })().catch((err) => {
      logger.error('[ApplicantReviewScreen] load failed', err)
      if (!cancelled) setError(t('applicantReview.errors.loadFailed'))
    })
    return () => { cancelled = true }
  }, [club?.id, club?.mens_league_id, club?.womens_league_id, club?.current_world_club_id, roleId, applicationId, t])

  const p = review?.person
  // Phone: once the name has gone under where the bar sits, a plain bar takes
  // over (back, the name, "…"). Before, nothing stayed at the top, so there was
  // no way back and no name while reading an applicant (iPhone review 2026-12-22).
  const phoneNameRef = useRef<HTMLHeadingElement>(null)
  const phoneBarRef = useRef<HTMLDivElement>(null)
  const [topBarOn, setTopBarOn] = useState(false)
  const phoneReady = Boolean(p && review)
  useEffect(() => {
    if (!phoneReady) return
    const update = () => {
      const name = phoneNameRef.current
      const bar = phoneBarRef.current
      if (!name || !bar) return
      // Not laid out (the desktop pane, where this branch is hidden): no bar.
      // The glass buttons scroll away with the photo; the bar's own place is the fixed line.
      const line = bar.getBoundingClientRect()
      setTopBarOn(line.height > 0 && name.getBoundingClientRect().bottom <= line.bottom)
    }
    update()
    // Captured: the screen scrolls in its own box, and that event does not bubble.
    document.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)
    return () => {
      document.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
    }
  }, [phoneReady, applicationId])
  const firstName = p?.full_name?.trim().split(/\s+/)[0] || t('applicantReview.playerFallback')
  const onRoad = review ? isOnRoad(review.status) : false
  const road = useApplicationRoad({ applicationId, roleId, clubId: club?.id ?? null, playerId, enabled: onRoad })
  const roadData = road.data
  // Who the offer and the signing are with: the club, or — for a coach who
  // recruits — the organisation the role is for, never the coach.
  const organisation = usePublisherOrganisation(roadData?.role)
  const signingNeedsClub = onRoad && coachSigningNeedsClub(club, roadData?.role)
  // The D4 sheets are lazy chunks: fetch them as soon as the road shows so
  // the first tap on "Make an offer" opens the sheet instead of waiting on a
  // download with a null fallback (QA 2 Oct: the first tap did nothing).
  useEffect(() => {
    if (!onRoad) return
    void import('./OfferSheet')
    void import('./MarkSignedSheet')
  }, [onRoad])
  const steps = review && onRoad
    ? roadSteps({ status: review.status, talked: roadData?.talked ?? false, trial: roadData?.trial ?? false, firstName, shortlistedAt: roadData?.shortlistedAt, offer: roadData?.offer, signedAt: roadData?.signedAt })
    : []
  const roleLabel = roadData?.role ? inviteRoleLabel(roadData.role) : t('applicantReview.roleFallback')
  const liveOffer = roadData?.offer?.status === 'live' ? roadData.offer : null
  // The player declined the newest offer: their reason, grey, under the road.
  const declinedNote = onRoad ? offerDeclinedNote(firstName, roadData?.offer) : null
  // A road step moved: the review, the Applicants list and the road all follow.
  const moved = (status: string | null) => {
    if (status) {
      setReview((r) => (r ? { ...r, status } : r))
      patchRoleApplicantStatus(roleId, applicationId, status)
    }
    void road.refetch()
  }
  const sendOffer = async (d: OfferDraft) => {
    const res = await signing.makeOffer(applicationId, d)
    if (res.ok) { setSheet(null); addToast(liveOffer ? t('applicantReview.toasts.offerUpdated', { name: firstName }) : t('applicantReview.toasts.offerSent', { name: firstName }), 'success'); moved('offered') }
  }
  const markSigned = async (closeRole: boolean) => {
    const res = await signing.markSigned(applicationId, closeRole)
    if (res.ok) { setSheet(null); addToast(t('applicantReview.toasts.askedToConfirm', { name: firstName }), 'success'); moved('signed_pending_confirmation') }
  }
  const toggleTrial = async () => {
    const res = await signing.setTrial(applicationId, !(roadData?.trial ?? false))
    if (res.ok) void road.refetch()
  }
  const runConfirm = async () => {
    if (confirm === 'withdraw_offer' && liveOffer) {
      const res = await signing.withdrawOffer(liveOffer.id, applicationId)
      if (!res.ok) throw new Error(res.error)
      moved('shortlisted')
    } else if (confirm === 'undo_signing') {
      const res = await signing.undoMarkSigned(applicationId)
      if (!res.ok) throw new Error(res.error)
      moved(typeof res.data.status === 'string' ? res.data.status : null)
    }
  }
  const pickMenu = (item: RoadMenuItem) => {
    setSheet(null)
    if (item === 'decline') setDeclining(true)
    else if (item === 'mark_signed') setSheet('sign')
    else setConfirm(item)
  }
  const rows = useMemo(() => {
    if (!review) return []
    const lastDays = review.person.last_active_at ? Math.max(0, Math.floor((Date.now() - new Date(review.person.last_active_at).getTime()) / 86_400_000)) : null
    return fitRows(review.fit?.components ?? {}, {
      roleGender: review.roleGender,
      playerCategoryLabel: categoryToDisplay(review.person.playing_category) || null,
      firstName,
      lastActiveDays: lastDays,
      playerClub: review.playerClub?.name ?? null,
      playerLeagueKnown: Boolean(review.playerClub?.leagueBanded),
      clubLeagueKnown: review.clubLeagueBanded,
      coach: review.roleKind === 'coach' ? { categories: review.person.coaching_categories } : undefined,
    })
  }, [review, firstName])

  const countryRow = (id: number | null) => {
    const c = id ? countries.find((x) => x.id === id) : null
    return c ? [c.flag_emoji, countryLabel(c.common_name || c.name)].filter(Boolean).join(' ') : null
  }
  const passports = [countryRow(p?.nationality_country_id ?? null), countryRow(p?.nationality2_country_id ?? null)].filter((x): x is string => Boolean(x))
  const days = review?.status === 'pending' ? daysLeftToReply(review.appliedAt, review.expiryDays) : null
  const replyLine = days === null ? null : days === 0 ? t('applicantReview.closesToday') : t('applicantReview.daysLeftToReply', { daysLeft: daysLeftLabel(days) })
  const appliedLine = review
    ? onRoad ? roadHeaderLine(roadData?.shortlistedAt, review.appliedAt, undefined, review.status) : [t('applicantReview.appliedOn', { date: monthDay(review.appliedAt) }), review.status === 'pending' && replyLine ? midSentence(replyLine) : null].filter(Boolean).join(', ')
    : ''
  // Back to the list that is already behind, not to a second copy on top of it
  // (its Back led here again); opened from Activity, back to Activity.
  const listPath = (location.state as { from?: string } | null)?.from ?? `/dashboard/opportunities/${roleId}/applicants`
  const [behind] = useState(entryBehind)
  const backToApplicants = () => {
    const steps = stepsBackTo(listPath) ?? (behind ? -1 : null)
    if (steps) navigate(steps)
    else navigate(listPath)
  }

  // Club speed CS7 (Figma 05 204:1358): on the phone, after a decision on an
  // applicant To review, the next one To review comes up (oldest first, like
  // desktop S/M/D), with "N of M to review"; the Undo toast stays on screen.
  // Back still returns to the list. Nothing left → back to the list.
  const run = useReviewRun((st) => st.runs[roleId] ?? 0)
  const stepRun = useReviewRun((st) => st.step)
  const resetRun = useReviewRun((st) => st.reset)
  // Opened from the list (not by moving on): a new run starts at 0.
  const advancedHere = Boolean((location.state as { advanced?: boolean } | null)?.advanced)
  useEffect(() => { if (!pane && !advancedHere) resetRun(roleId) }, [pane, advancedHere, resetRun, roleId])
  const waitingNow = (cachedRoleApplicants(roleId) ?? []).filter((a) => a.status === 'pending')
  const reviewTotal = run + waitingNow.length
  const showCounter = review?.status === 'pending' && reviewTotal > 1 && waitingNow.some((a) => a.applicationId === applicationId)
  const advance = (prevStatus: string) => {
    if (prevStatus !== 'pending') { backToApplicants(); return }
    const next = (cachedRoleApplicants(roleId) ?? [])
      .filter((a) => a.status === 'pending' && a.applicationId !== applicationId)
      .sort((a, b) => (a.appliedAt ?? '').localeCompare(b.appliedAt ?? ''))[0]
    if (!next) { backToApplicants(); return }
    const from = (location.state as { from?: string } | null)?.from
    stepRun(roleId, 1)
    navigate(`/dashboard/opportunities/${roleId}/applicants/${next.applicationId}`, { replace: true, state: { from, advanced: true } })
  }

  const decide = (status: 'shortlisted' | 'maybe') => {
    if (!review) return
    const prev = review.status
    const metadata = { ...review.metadata, status_reason: null } as unknown as Json
    holdDecision({ kind: 'status', applicationId, status, metadata }, (ok, withdrawn) => {
      if (ok) trackDbEvent('applicant_status_change', 'application', applicationId, { new_status: status, reason: null })
      else if (withdrawn) { patchRoleApplicantStatus(roleId, applicationId, 'withdrawn'); addToast(withdrawnApplicationMessage(), 'info') }
      else { patchRoleApplicantStatus(roleId, applicationId, prev); addToast(t('applicantReview.toasts.decisionFailed'), 'error') }
    })
    patchRoleApplicantStatus(roleId, applicationId, status)
    showUndo({ applicationId, text: decisionToast(firstName, status), onUndo: () => { patchRoleApplicantStatus(roleId, applicationId, prev); if (!pane && prev === 'pending') stepRun(roleId, -1) } })
    if (pane) onDecided?.(status)
    else advance(prev)
  }

  const decline = (reason: string, message: string) => {
    if (!review) return
    const prev = review.status
    setDeclining(false)
    holdDecision({ kind: 'decline', applicationId, reason, message }, (ok, withdrawn, movedOn) => {
      if (ok) trackDbEvent('applicant_status_change', 'application', applicationId, { new_status: 'rejected', reason })
      else if (withdrawn) { patchRoleApplicantStatus(roleId, applicationId, 'withdrawn'); addToast(withdrawnApplicationMessage(), 'info') }
      else if (movedOn) { patchRoleApplicantStatus(roleId, applicationId, prev); addToast(applicationMovedOnMessage(), 'info') }
      else { patchRoleApplicantStatus(roleId, applicationId, prev); addToast(t('applicantReview.toasts.declineFailed'), 'error') }
    })
    patchRoleApplicantStatus(roleId, applicationId, 'rejected')
    showUndo({ applicationId, text: decisionToast(firstName, 'rejected'), onUndo: () => { patchRoleApplicantStatus(roleId, applicationId, prev); if (!pane && prev === 'pending') stepRun(roleId, -1) } })
    if (pane) onDecided?.('rejected')
    else advance(prev)
  }

  const message = async () => {
    if (!user || !p) return
    const { data: conv } = await supabase
      .from('conversations')
      .select('id')
      .or(`and(participant_one_id.eq.${user.id},participant_two_id.eq.${p.id}),and(participant_one_id.eq.${p.id},participant_two_id.eq.${user.id})`)
      .maybeSingle()
    // Back label names where Chat returns (DEV NOTE 355:923: "Leandro"); a
    // chat started here is an Application conversation.
    const state = { returnTo: location.pathname, from: location.pathname, messageOrigin: 'Application', backLabel: p.full_name?.trim().split(/\s+/)[0] || undefined }
    if (conv?.id) navigate(`/messages?conversation=${conv.id}`, { state })
    else navigate(`/messages?new=${p.id}`, { state })
  }

  const note = review ? applicationNote(review.metadata) : null
  // Same number as the profile's Videos (profileVideoTotal): every tile, reels
  // and the legacy highlight link included. Clubs see recruiters-only rows, so
  // nothing is locked here.
  const videos = profileVideoTotal({
    videoRows: scroll.highlights.length + scroll.fullMatches.length + scroll.reels.length,
    fullGameLinks: scroll.fullGameLinks.length,
    hasLegacyHighlight: Boolean(p?.highlight_video_url?.trim()),
    lockedFullMatches: 0,
    lockedHighlights: 0,
  })
  const avatar = p?.avatar_url ? getImageUrl(p.avatar_url, 'avatar-lg') ?? p.avatar_url : null
  // Hero chips (Figma O9): the stage in brand while new, glass otherwise; applied + days left beside it.
  const heroStatus = (() => {
    if (!review) return { label: '', brand: false }
    const road = clubRoadTag(review.status) ?? closedApplicantTag(review.status)
    if (road) return { label: road, brand: false }
    if (review.status === 'pending') return { label: t('applicantReview.status.new'), brand: true }
    if (review.status === 'shortlisted') return { label: t('applicantReview.status.shortlisted'), brand: false }
    if (review.status === 'maybe') return { label: t('applicantReview.status.maybe'), brand: false }
    if (review.status === 'rejected') return { label: t('applicantReview.status.notAFit'), brand: false }
    return { label: review.status, brand: false }
  })()
  const nats = p ? nationalityCountries([p.nationality_country_id, p.nationality2_country_id], countries) : []
  // Positions for a player, specialization then categories for a coach: by the side applied with.
  const roleLine = p ? (review?.asRole ? sideLine(review.asRole.side) : playerPositionsLine({ role: p.role, position: p.position, secondaryPosition: p.secondary_position })) : ''
  const heroLine = p ? [roleLine, review?.age ? String(review.age) : null].filter(Boolean).join(', ') : ''
  const bothMainFirst = review?.asRole?.bothMainFirst ?? null
  const otherTile = review?.asRole?.other ? otherRoleTile(review.asRole.other) : null
  // The role was removed after applying: what was sent stays, with a note in the place of the fit.
  const sentCopyNote = review?.asRole?.isLive === false ? tClub('recruitingCopy.twoRoles.sentCopyNote') : null
  // No fit, no card: a removed role, or an opportunity with no team to compare with.
  const showFit = Boolean(review && review.status !== 'withdrawn' && review.fit)
  const statusNote = review && review.status !== 'pending' && !onRoad
    ? ({ shortlisted: t('applicantReview.statusNote.shortlisted'), maybe: t('applicantReview.statusNote.maybe'), rejected: t('applicantReview.statusNote.rejected'), no_response: t('applicantReview.statusNote.noResponse'), filled: t('applicantReview.statusNote.filled'), withdrawn: t('applicantReview.statusNote.withdrawn') } as Record<string, string>)[review.status] ?? null
    : null
  // Closed applications (no reply, filled, withdrawn, signing statuses) can't
  // be re-decided: no decision bar, just the grey note with Message.
  const decidable = review ? isDecidableApplicationStatus(review.status) && !onRoad : false
  // A coach with no club on the role or the profile can't mark a signing yet:
  // the career entry would be named after the coach (coachSigningNeedsClub).
  // The email deep link opens the Decline sheet once, when the review has
  // loaded and the application can still be declined; the param is dropped
  // so Back or a refresh never re-opens it.
  useEffect(() => {
    if (!review || declineLinkHandled.current || !wantsDeclineSheet(searchParams)) return
    declineLinkHandled.current = true
    const next = new URLSearchParams(searchParams)
    next.delete(DECLINE_DEEP_LINK_PARAM)
    setSearchParams(next, { replace: true })
    if (canOpenLinkedDecline(review.status, decidable)) {
      setLinkedDeclineReason(DECLINE_DEEP_LINK_REASON)
      setDeclining(true)
    }
  }, [review, decidable, searchParams, setSearchParams])
  useEffect(() => {
    if (!actionsRef) return
    actionsRef.current = {
      shortlist: () => { if (decidable && review?.status !== 'shortlisted') decide('shortlisted') },
      maybe: () => { if (decidable && review?.status !== 'maybe') decide('maybe') },
      decline: () => { if (decidable && review?.status !== 'rejected') setDeclining(true) },
    }
    return () => { actionsRef.current = null }
  })
  const roadAction = review && onRoad ? roadMainAction(review.status) : null
  const mainAction = signingNeedsClub && roadAction === 'mark_signed' ? null : roadAction
  const menu = (review && onRoad ? roadMenu(review.status) : []).filter((item) => !(signingNeedsClub && item === 'mark_signed'))
  const waitingLine = review && onRoad
    ? signingNeedsClub && roadAction === 'mark_signed' ? coachSigningNeedsClubNote() : roadWaitingLine(review.status, firstName)
    : null

  function renderPane() {
    const fitLine = review?.fit?.state ? fitChipLabel(review.fit.state) : null
    const H2 = 'text-[22px] font-bold leading-7 tracking-[-0.01em] text-ink-1'
    return (
      <div className="min-w-0 pb-16" data-testid="applicant-review-pane">
        {error && <p className="py-6 text-row text-ink-2">{error}</p>}
        {!error && !review && <div className="h-[380px] animate-pulse rounded-[24px] bg-surface-subtle" />}
        {p && review && (
          <>
            <div className="flex gap-6">
              <div className="relative h-[380px] w-[300px] shrink-0 overflow-hidden rounded-[24px] bg-surface-subtle" data-testid="review-photo">
                {avatar
                  ? <img src={getImageUrl(p.avatar_url, 'feed-full') ?? avatar} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  : <span className="absolute inset-0 flex items-center justify-center"><EntityAvatar src={null} name={p.full_name} role={p.role} size={120} /></span>}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="flex items-start gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                    <span className={cn('rounded-full px-2.5 py-[3px] text-caption font-semibold', heroStatus.brand ? 'bg-brand-soft text-brand-primary' : 'bg-surface-muted text-ink-2')} data-testid="review-status-chip">{heroStatus.label}</span>
                    {appliedLine && <span className={cn('rounded-full bg-surface-subtle px-2.5 py-[3px] text-caption font-semibold', review.status === 'pending' && isClubReplyUrgent(review.appliedAt, days) ? 'text-status-warning' : 'text-ink-2')}>{appliedLine}</span>}
                  </div>
                  <ProfileActionMenu
                    targetId={p.id}
                    targetName={p.full_name ?? t('applicantReview.playerFallback')}
                    showBlock={false}
                    triggerClassName="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
                    iconClassName="h-[18px] w-[18px]"
                    leadingItems={[
                      { key: 'message', label: t('applicantReview.menuMessage'), icon: <MessageCircle className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => void message() },
                      { key: 'profile', label: t('applicantReview.viewFullProfile'), icon: <UserRound className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => navigate(`/players/id/${p.id}`, { state: { from: location.pathname } }) },
                    ]}
                  />
                </div>
                <h1 className="text-[34px] font-bold leading-[41px] tracking-[-0.015em] text-ink-1" data-testid="review-name">{p.full_name}</h1>
                <p className="-mt-1 text-[17px] leading-[22px] text-ink-2">{heroLine}</p>
                {bothMainFirst && <TwoRolesMark first={bothMainFirst} />}
                {nats.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2" data-testid="review-nationalities">
                    {nats.map((c) => (
                      <span key={c.id} className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle px-2.5 py-1 text-secondary font-semibold text-ink-1">
                        {c.flag && <span aria-hidden="true">{c.flag}</span>}{c.name}
                      </span>
                    ))}
                    {nats.some((c) => c.isEu) && <EuBadge surface="light" />}
                  </div>
                )}
                {fitLine && review.fit?.state && review.status !== 'withdrawn' && (
                  <p className="flex" data-testid="review-fit-line">
                    <FitBadge state={review.fit.state} />
                  </p>
                )}
                {statusNote && <p className="rounded-[12px] bg-surface-subtle px-3.5 py-2.5 text-secondary text-ink-2">{statusNote}</p>}
                {decidable && (
                  <div data-testid="decision-bar">
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setDeclining(true)} disabled={review.status === 'rejected'} className="flex h-[52px] shrink-0 items-center whitespace-nowrap px-4 justify-center rounded-full bg-surface-subtle text-[16px] font-semibold text-status-danger transition-colors hover:bg-surface-muted disabled:opacity-40">{t('applicantReview.decision.notAFit')}</button>
                      <button type="button" onClick={() => decide('maybe')} disabled={review.status === 'maybe'} className="flex h-[52px] shrink-0 items-center whitespace-nowrap px-4 justify-center rounded-full bg-surface-subtle text-[16px] font-semibold text-ink-1 transition-colors hover:bg-surface-muted disabled:opacity-40">{t('applicantReview.decision.maybe')}</button>
                      <button type="button" onClick={() => decide('shortlisted')} disabled={review.status === 'shortlisted'} className="flex h-[52px] min-w-fit flex-1 items-center justify-center whitespace-nowrap rounded-full px-4 bg-hockia-primary text-[16px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40">
                        {t('applicantReview.decision.shortlist')}
                      </button>
                    </div>
                    <button type="button" onClick={() => void message()} className="mt-2 text-secondary font-semibold text-hockia-primary hover:underline">{t('applicantReview.messageName', { name: firstName })}</button>
                  </div>
                )}
                {onRoad && (
                  <div className="flex flex-wrap items-center gap-2.5" data-testid="road-bar">
                    {menu.length > 0 && (
                      <button type="button" onClick={() => setSheet('menu')} aria-label={t('applicantReview.moreActions')} className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-surface-subtle text-ink-1 hover:bg-surface-muted" data-testid="road-more">
                        <MoreHorizontal className="h-5 w-5" strokeWidth={2} />
                      </button>
                    )}
                    <button type="button" onClick={() => void message()} className="flex h-[52px] shrink-0 items-center justify-center rounded-full bg-surface-subtle px-5 text-[16px] font-semibold text-ink-1 hover:bg-surface-muted">{t('applicantReview.message')}</button>
                    {mainAction ? (
                      <button type="button" onClick={() => setSheet(mainAction === 'mark_signed' ? 'sign' : 'offer')} disabled={mainAction === 'edit_offer' && !liveOffer} className="flex h-[52px] min-w-fit flex-1 items-center justify-center whitespace-nowrap rounded-full bg-hockia-primary px-5 text-[16px] font-semibold text-white disabled:opacity-60" data-testid="road-main">
                        <span>{mainAction === 'make_offer' ? t('applicantReview.road.makeOffer') : mainAction === 'edit_offer' ? t('applicantReview.road.editOffer') : t('applicantReview.road.markSigned')}</span>
                      </button>
                    ) : waitingLine ? (
                      <span className="flex min-h-12 min-w-0 flex-1 items-center justify-center rounded-[20px] bg-surface-grouped px-3 py-1.5 text-center text-secondary font-semibold leading-[17px] text-ink-2" data-testid="road-waiting">{waitingLine}</span>
                    ) : null}
                  </div>
                )}
                {!decidable && !onRoad && (
                  <div className="flex items-center gap-2 text-secondary text-ink-2" data-testid="closed-application-note">
                    <Lock className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={2} /> {closedApplicationNote(review.status, firstName)}
                    <button type="button" onClick={() => void message()} className="ml-auto shrink-0 font-semibold text-hockia-primary hover:underline">{t('applicantReview.message')}</button>
                  </div>
                )}
              </div>
            </div>

            {onRoad && (
              <div className="pt-6">
                <RoadToSigningCard steps={steps} onMessage={() => void message()} onToggleTrial={review.status !== 'signed' ? () => void toggleTrial() : undefined} trialBusy={signing.busy} />
                {declinedNote && <p className="mt-2 rounded-card bg-surface-grouped px-3.5 py-2.5 text-secondary leading-[18px] text-ink-2" data-testid="road-decline-note">{declinedNote}</p>}
              </div>
            )}

            {note && (
              <section className="pt-8" data-testid="applicant-note">
                <h2 className={H2}>{t('applicantReview.inTheirWords')}</h2>
                <p className="mt-2 max-w-[72ch] whitespace-pre-wrap break-words text-[17px] leading-[26px] text-ink-1">“{note}”</p>
              </section>
            )}

            {p.role === 'player' && <LevelCard level={level} loading={levelLoading} className="mt-8" />}
            <div className={cn('grid grid-cols-2 gap-4', p.role === 'player' ? 'pt-4' : 'pt-8')}>
              {showFit
                ? <FitCard state={review.fit?.state} rows={rows} />
                : sentCopyNote
                  ? <p className="self-start rounded-[12px] bg-surface-subtle px-3.5 py-2.5 text-secondary text-ink-2" data-testid="sent-copy-note">{sentCopyNote}</p>
                  : <span />}
              <div className="overflow-hidden self-start rounded-2xl border border-line bg-white">
                {[
                  ...(review.age ? [{ k: t('applicantReview.facts.age'), v: String(review.age) }] : []),
                  ...(p.base_location ? [{ k: t('applicantReview.facts.basedIn'), v: placeText(p.base_location) }] : []),
                  ...(review.playerClub ? [{ k: t('applicantReview.facts.club'), v: review.playerClub.name }] : []),
                ].map((row, i) => (
                  <div key={row.k}>
                    {i > 0 && <div className="ml-3.5 h-[0.5px] bg-line" />}
                    <div className="flex h-[46px] items-center justify-between gap-3 px-3.5">
                      <span className="text-row text-ink-2">{row.k}</span>
                      <span className="min-w-0 truncate text-row font-medium text-ink-1">{row.v}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {otherTile && (
              <div className="pt-4" data-testid="other-role-tile">
                <FactTile full label={otherTile.label} value={otherTile.value} detail={otherTile.detail} onClick={() => navigate(`/players/id/${p.id}`, { state: { from: location.pathname } })} />
              </div>
            )}

            {videos > 0 && (
              <section className="pt-8">
                <div className="flex items-center justify-between pb-3">
                  <h2 className={H2}>{t('applicantReview.videos')}</h2>
                  <button type="button" onClick={() => navigate(`/players/id/${p.id}/videos`, { state: { from: location.pathname } })} className="text-row font-semibold text-hockia-primary hover:underline">{t('applicantReview.seeAllVideos', { total: videos })}</button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {scroll.fullGameLinks.slice(0, 2).map((l) => (
                    <a key={l.id} href={safeVideoHref(l.video_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="relative flex aspect-video flex-col justify-end overflow-hidden rounded-[16px] bg-gradient-to-br from-ink-1 to-ink-2 p-3 text-left">
                      <span className="absolute left-2.5 top-2.5 rounded-full bg-black/70 px-2 py-[3px] text-[11px] font-semibold text-white">{t('applicantReview.fullMatch')}</span>
                      <span className="absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-white"><ExternalLink className="h-3 w-3" /></span>
                      <span className="truncate text-secondary font-semibold text-white">{l.match_title?.trim() || (l.opponent_team ? t('applicantReview.versus', { team: l.opponent_team }) : t('applicantReview.fullMatch'))}</span>
                    </a>
                  ))}
                  {[...scroll.fullMatches, ...scroll.highlights].slice(0, Math.max(0, 4 - scroll.fullGameLinks.slice(0, 2).length)).map((v, i) => (
                    <ProfileVideoTile key={v.id} video={v} locked={false} canWatch eager={i < 2} onOpen={() => navigate(`/players/id/${p.id}/videos`, { state: { from: location.pathname } })} className="aspect-video w-full" />
                  ))}
                </div>
              </section>
            )}

            {scroll.career.length > 0 && (
              <section className="pt-8">
                <div className="flex items-center justify-between pb-2">
                  <h2 className={H2}>{t('applicantReview.career')}</h2>
                  <button type="button" onClick={() => navigate(`/players/id/${p.id}/journey`, { state: { from: location.pathname } })} className="text-row font-semibold text-hockia-primary hover:underline">{t('applicantReview.seeAll')}</button>
                </div>
                {scroll.career.slice(0, 3).map((c, i, arr) => (
                  <CareerRow key={c.id} entry={c} last={i === arr.length - 1} flag={countryRow(c.representedCountryId)?.split(' ')[0] ?? null} locationFlag={flagForCountryName(countries, c.locationCountry)} />
                ))}
              </section>
            )}

            {(p.specialist_skills ?? []).length > 0 && (
              <section className="pt-8">
                <h2 className={`${H2} pb-2`}>{t('applicantReview.specialistSkills')}</h2>
                <div className="flex flex-wrap gap-x-3.5 gap-y-2">
                  {(p.specialist_skills ?? []).map((sk) => (
                    <span key={sk} className="flex items-center gap-[7px] text-[14px] font-medium text-ink-1">
                      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-[7px] bg-hockia-soft text-hockia-primary"><Target className="h-3.5 w-3.5" strokeWidth={2} /></span>
                      {specialistSkillLabel(sk)}
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section className="pt-8">
              <h2 className={`${H2} pb-2`}>{t('applicantReview.references')}</h2>
              <div className="grid grid-cols-2 gap-3">
                {acceptedReferences.length === 0
                  ? <p className="col-span-2 text-[14px] leading-5 text-ink-2">{t('applicantReview.noReferences')}</p>
                  : acceptedReferences.slice(0, 2).map((r) => (
                    <ReferenceCard key={r.id} reference={r} onOpen={() => navigate(`/players/id/${p.id}/references`, { state: { from: location.pathname } })} />
                  ))}
              </div>
            </section>
          </>
        )}
        {overlays}
      </div>
    )
  }

  const overlays = (
    <>
      {/* "…" on the road: what the server allows at this step. */}
      <BottomSheet open={sheet === 'menu'} onClose={() => setSheet(null)} ariaLabel={t('applicantReview.moreActions')}>
        <div className="px-3 pb-2 pt-1" data-testid="road-menu">
          {menu.map((item) => (
            <button key={item} type="button" onClick={() => pickMenu(item)} className={cn('flex h-12 w-full items-center rounded-xl px-3 text-left text-[16px] font-medium', item === 'decline' || item === 'withdraw_offer' || item === 'undo_signing' ? 'text-status-danger' : 'text-ink-1')} data-testid={`road-menu-${item}`}>
              {t(MENU_LABEL_KEY[item])}
            </button>
          ))}
          <button type="button" onClick={() => setSheet(null)} className="flex h-12 w-full items-center justify-center text-[16px] font-semibold text-ink-1">{t('applicantReview.cancel')}</button>
        </div>
      </BottomSheet>
      {sheet === 'offer' && (
        <Suspense fallback={null}>
          <OfferSheet
            open
            firstName={firstName}
            roleLabel={roleLabel}
            role={roadData?.role ?? null}
            current={liveOffer}
            publisherIsClub={organisation.isClub}
            organisation={organisation.name}
            busy={signing.busy}
            onClose={() => setSheet(null)}
            onSend={(d) => void sendOffer(d)}
          />
        </Suspense>
      )}
      {sheet === 'sign' && p && (
        <Suspense fallback={null}>
          <MarkSignedSheet
            open
            firstName={firstName}
            playerAvatar={avatar}
            playerName={p.full_name}
            clubAvatar={organisation.avatarUrl}
            clubName={organisation.name}
            publisherIsClub={organisation.isClub}
            roleLabel={roleLabel}
            waiting={roadData?.waiting ?? 0}
            busy={signing.busy}
            onClose={() => setSheet(null)}
            onConfirm={(closeRole) => void markSigned(closeRole)}
          />
        </Suspense>
      )}
      {/* Danger confirmations are sheets, like Decline (one surface per screen). */}
      <ConfirmSheet
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={runConfirm}
        title={confirm === 'withdraw_offer' ? t('applicantReview.confirm.withdrawTitle') : t('applicantReview.confirm.undoTitle')}
        message={confirm === 'withdraw_offer'
          ? t('applicantReview.confirm.withdrawBody', { name: firstName })
          : t('applicantReview.confirm.undoBody', { name: firstName })}
        confirmLabel={confirm === 'withdraw_offer' ? t('applicantReview.confirm.withdrawConfirm') : t('applicantReview.confirm.undoConfirm')}
        busyLabel={confirm === 'withdraw_offer' ? t('applicantReview.confirm.withdrawBusy') : t('applicantReview.confirm.undoBusy')}
        testId="road-confirm"
      />

      {p && (
        <DeclineSheet open={declining} applicationId={applicationId} firstName={firstName} hasName={Boolean(p.full_name?.trim())} onCancel={() => { setDeclining(false); setLinkedDeclineReason(null) }} onSend={decline} initialReason={linkedDeclineReason} />
      )}
    </>
  )

  if (pane) return renderPane()

  const phoneBackLabel = behind && !/\/applicants(\?|$)/.test(behind) ? tCommon('detailNav.back') : t('applicantReview.backToApplicants')
  // Founder ruling: the applicant "…" = Message · View full profile · Report.
  // Drawn twice on the phone: glass over the photo, ink in the bar once scrolled.
  const phoneMenu = (triggerClassName: string, iconClassName: string) => (
    <ProfileActionMenu
      targetId={p!.id}
      targetName={p!.full_name ?? t('applicantReview.playerFallback')}
      showBlock={false}
      triggerClassName={triggerClassName}
      iconClassName={iconClassName}
      leadingItems={[
        { key: 'message', label: t('applicantReview.menuMessage'), icon: <MessageCircle className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => void message() },
        { key: 'profile', label: t('applicantReview.viewFullProfile'), icon: <UserRound className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => navigate(`/players/id/${p!.id}`, { state: { from: location.pathname } }) },
      ]}
    />
  )

  return (
    <div className="flex h-app-screen flex-col bg-white lg:hidden" data-testid="applicant-review-screen">
      {/* Room for the decision bar when enlarged text wraps it to three rows. */}
      <div className="flex-1 overflow-y-auto pb-[13.5rem]">
        {error && <p className="px-5 py-6 text-row text-ink-2">{error}</p>}
        {p && review && (
          <>
            {/* Figma O9 169:642: the applicant's photo as a hero under the status bar; glass back + "…". */}
            <CoverStatusBar cover={coverRef} covered={topBarOn} />
            <div
              ref={phoneBarRef}
              className={cn('fixed inset-x-0 top-0 z-40 border-b border-line bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur-[20px] lg:hidden', topBarOn ? 'opacity-100' : 'pointer-events-none opacity-0')}
              aria-hidden={!topBarOn}
              inert={!topBarOn}
              data-testid="review-top-bar"
            >
              <div className="flex h-[52px] items-center px-2">
                <button type="button" onClick={backToApplicants} aria-label={phoneBackLabel} className="flex h-11 w-11 shrink-0 items-center justify-center text-ink-1" data-testid="review-top-bar-back">
                  <BackGlyph className="h-6 w-6" strokeWidth={1.75} />
                </button>
                <p className="min-w-0 flex-1 truncate px-1 text-center font-display text-[17px] font-bold leading-[21px] tracking-[-0.02em] text-ink-1" data-testid="review-top-bar-name">{p.full_name}</p>
                {phoneMenu('flex h-11 w-11 shrink-0 items-center justify-center text-ink-1', 'h-[22px] w-[22px]')}
              </div>
            </div>
            <div ref={coverRef}>
            <RoleCover
              coverUrl={p.avatar_url}
              palette={null}
              scrim="portrait"
              keepSmallPhoto
              photoFallback={<span className="absolute inset-0 flex items-center justify-center"><EntityAvatar src={null} name={p.full_name} role={p.role} size={120} /></span>}
              className="w-full"
              style={{ height: HERO_HEIGHT }}
            >
              <div className="absolute inset-x-4 flex items-center justify-between" style={{ top: 'calc(env(safe-area-inset-top) + 8px)' }}>
                <button type="button" onClick={backToApplicants} aria-label={phoneBackLabel} className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-[10px]" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }} data-testid="review-back">
                  <BackGlyph className="h-5 w-5" strokeWidth={2.2} />
                </button>
                {showCounter && (
                  <span className="flex h-9 items-center rounded-full px-3 text-secondary font-semibold text-white" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }} data-testid="review-counter">
                    {t('applicantReview.counter', { current: run + 1, total: reviewTotal })}
                  </span>
                )}
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-[10px]" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}>
                  {phoneMenu('flex h-9 w-9 items-center justify-center rounded-full text-white', 'h-[18px] w-[18px]')}
                </span>
              </div>
              <div className="absolute inset-x-4 bottom-4 isolate flex flex-col gap-1.5">
                {/* The text carries its own shade (design, 31 December): with the two-roles mark the name sits higher, where a light photo has none. */}
                <div aria-hidden="true" className="pointer-events-none absolute -inset-x-4 -bottom-4 top-0 -z-10" style={{ background: 'linear-gradient(180deg, rgba(15,15,20,0) 0%, rgba(15,15,20,.44) 36%, rgba(15,15,20,.52) 56%, rgba(15,15,20,.52) 100%)' }} />
                <div className="flex flex-wrap gap-1.5">
                  <GlassChip className={heroStatus.brand ? '!border-transparent' : ''} testId="review-status-chip">
                    {heroStatus.brand && <span aria-hidden="true" className="absolute inset-0 -z-10 rounded-full" style={{ backgroundColor: 'rgba(107,43,217,0.9)' }} />}
                    {heroStatus.label}
                  </GlassChip>
                  {appliedLine && <GlassChip className={review.status === 'pending' && isClubReplyUrgent(review.appliedAt, days) ? '!text-status-warning' : ''}>{appliedLine}</GlassChip>}
                </div>
                <h1 ref={phoneNameRef} className="text-title-xl text-white" data-testid="review-name">{p.full_name}</h1>
                <p className="line-clamp-2 text-secondary text-white/85">{heroLine}</p>
                {bothMainFirst && <TwoRolesMark first={bothMainFirst} surface="photo" />}
                {/* Its own line, and it wraps: a second nationality is never cut. */}
                <NationalityPills nationalities={nats} className="pt-0.5" />
              </div>
            </RoleCover>
            </div>

            {statusNote && <p className="mx-4 mb-3 mt-4 rounded-[12px] bg-surface-subtle px-3.5 py-2.5 text-secondary text-ink-2">{statusNote}</p>}

            {onRoad && (
              <div className="px-4 pb-4 pt-4">
                <RoadToSigningCard
                  steps={steps}
                  onMessage={() => void message()}
                  onToggleTrial={review.status !== 'signed' ? () => void toggleTrial() : undefined}
                  trialBusy={signing.busy}
                />
                {declinedNote && (
                  <p className="mt-2 rounded-card bg-surface-grouped px-3.5 py-2.5 text-secondary leading-[18px] text-ink-2" data-testid="road-decline-note">{declinedNote}</p>
                )}
              </div>
            )}

            {/* The applicant's note from the Apply sheet — their words, first. */}
            {note && (
              <section className="px-4 pb-5" data-testid="applicant-note">
                <h2 className="text-[20px] font-semibold leading-6 tracking-[-0.02em] text-ink-1">{t('applicantReview.inTheirWords')}</h2>
                <p className="mt-2 whitespace-pre-wrap break-words text-[16px] leading-[22px] text-ink-1">“{note}”</p>
              </section>
            )}

            {/* Level played — clubs only; the first thing under the name. */}
            {p.role === 'player' && (
              <div className="px-4 pt-4">
                <LevelCard level={level} loading={levelLoading} />
              </div>
            )}

            {/* Fit — clubs only; not for an application the player withdrew (read-only record). */}
            {showFit && (
              <div className="px-4 pt-4">
                <FitCard state={review.fit?.state} rows={rows} />
              </div>
            )}
            {!showFit && sentCopyNote && <p className="mx-4 mt-4 rounded-[12px] bg-surface-subtle px-3.5 py-2.5 text-secondary text-ink-2" data-testid="sent-copy-note">{sentCopyNote}</p>}

            {/* Facts */}
            <div className="px-5 pt-4">
              <div className="overflow-hidden rounded-2xl border border-line bg-white">
                {/* Passports, then a player's valid visas, then the rest. Each row draws
                    its own hairline unless it is the first in the card (FACT_ROW), so
                    the visas sit right after the passports whatever else is on file. */}
                {passports.map((v, i) => (
                  <FactRow key={`passport-${i}`} label={i === 0 ? t('applicantReview.facts.passport', { count: passports.length }) : ''} value={v} />
                ))}
                {p.role === 'player' && <ApplicantPermitRows playerId={p.id} />}
                {review.age ? <FactRow label={t('applicantReview.facts.age')} value={String(review.age)} /> : null}
                {p.base_location ? <FactRow label={t('applicantReview.facts.basedIn')} value={placeText(p.base_location)} /> : null}
                {review.playerClub && (
                  <>
                    <div className="ml-3.5 h-[0.5px] bg-line" />
                    <div className="flex h-[46px] items-center justify-between gap-3 px-3.5">
                      <span className="text-row text-ink-2">{t('applicantReview.facts.club')}</span>
                      <span className="flex min-w-0 items-center gap-1.5">
                        {review.playerClub.crest && (
                          <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] border-[0.5px] border-line bg-white">
                            <img src={getImageUrl(review.playerClub.crest, 'avatar-sm') ?? review.playerClub.crest} alt="" className="h-[18px] w-[18px] rounded-[25%] object-contain" />
                          </span>
                        )}
                        <span className="truncate text-row font-medium text-ink-1">{review.playerClub.name}</span>
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {otherTile && (
              <div className="px-5 pt-3" data-testid="other-role-tile">
                <FactTile full label={otherTile.label} value={otherTile.value} detail={otherTile.detail} onClick={() => navigate(`/players/id/${p.id}`, { state: { from: location.pathname } })} />
              </div>
            )}

            {/* Videos — full matches first (clubs always see them), then highlights */}
            {videos > 0 && (
              <>
                <div className="flex items-center justify-between px-5 pb-2 pt-[22px]">
                  <h2 className="text-[22px] font-bold leading-7 tracking-[-0.176px] text-ink-1">{t('applicantReview.videos')}</h2>
                  <button type="button" onClick={() => navigate(`/players/id/${p.id}/videos`, { state: { from: location.pathname } })} className="text-row font-semibold text-hockia-primary">{t('applicantReview.seeAllVideos', { total: videos })}</button>
                </div>
                <div className="flex gap-2.5 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {scroll.fullGameLinks.map((l) => (
                    <a key={l.id} href={safeVideoHref(l.video_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="relative flex h-[124px] w-[220px] shrink-0 flex-col justify-end overflow-hidden rounded-xl bg-gradient-to-br from-ink-1 to-ink-2 p-2.5 text-left">
                      <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-[3px] text-[11px] font-semibold text-white">{t('applicantReview.fullMatch')}</span>
                      <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-white"><ExternalLink className="h-3 w-3" /></span>
                      <span className="truncate text-secondary font-semibold text-white">{l.match_title?.trim() || (l.opponent_team ? t('applicantReview.versus', { team: l.opponent_team }) : t('applicantReview.fullMatch'))}</span>
                      <span className="truncate text-[11px] text-white/85">{[l.competition, l.minutes_played ? t('applicantReview.minutes', { minutes: l.minutes_played }) : null, l.shirt_number ? `#${l.shirt_number}` : null, videoLinkSite(l.video_url)].filter(Boolean).join(', ')}</span>
                    </a>
                  ))}
                  {[...scroll.fullMatches, ...scroll.highlights].map((v, i) => (
                    <ProfileVideoTile
                      key={v.id}
                      video={v}
                      locked={false}
                      canWatch
                      eager={i < 2}
                      onOpen={() => navigate(`/players/id/${p.id}/videos`, { state: { from: location.pathname } })}
                      className={cn('h-[124px] shrink-0', v.kind === 'full_match' ? 'w-[220px]' : 'w-[150px]')}
                    />
                  ))}
                </div>
              </>
            )}

            {/* Career — latest 2, See all */}
            {scroll.career.length > 0 && (
              <>
                <div className="flex items-center justify-between px-5 pb-2 pt-[22px]">
                  <h2 className="text-[22px] font-bold leading-7 tracking-[-0.176px] text-ink-1">{t('applicantReview.career')}</h2>
                  <button type="button" onClick={() => navigate(`/players/id/${p.id}/journey`, { state: { from: location.pathname } })} className="text-row font-semibold text-hockia-primary">{t('applicantReview.seeAll')}</button>
                </div>
                <div className="px-5">
                  {scroll.career.slice(0, 2).map((c, i, arr) => (
                    <CareerRow key={c.id} entry={c} last={i === arr.length - 1} flag={countryRow(c.representedCountryId)?.split(' ')[0] ?? null} locationFlag={flagForCountryName(countries, c.locationCountry)} />
                  ))}
                </div>
              </>
            )}

            {(p.specialist_skills ?? []).length > 0 && (
              <>
                <h2 className="px-5 pb-2 pt-[22px] text-[22px] font-bold leading-7 tracking-[-0.176px] text-ink-1">{t('applicantReview.specialistSkills')}</h2>
                <div className="flex flex-wrap gap-x-3.5 gap-y-2 px-5">
                  {(p.specialist_skills ?? []).map((s) => (
                    <span key={s} className="flex items-center gap-[7px] text-[14px] font-medium text-ink-1">
                      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-[7px] bg-hockia-soft text-hockia-primary"><Target className="h-3.5 w-3.5" strokeWidth={2} /></span>
                      {specialistSkillLabel(s)}
                    </span>
                  ))}
                </div>
              </>
            )}

            <h2 className="px-5 pb-2 pt-[22px] text-[22px] font-bold leading-7 tracking-[-0.176px] text-ink-1">{t('applicantReview.references')}</h2>
            <div className="flex flex-col gap-3 px-5 pb-7">
              {acceptedReferences.length === 0
                ? <p className="text-[14px] leading-5 text-ink-2">{t('applicantReview.noReferences')}</p>
                : acceptedReferences.slice(0, 2).map((r) => (
                  <ReferenceCard key={r.id} reference={r} onOpen={() => navigate(`/players/id/${p.id}/references`, { state: { from: location.pathname } })} />
                ))}
            </div>
          </>
        )}
      </div>

      {/* Decision bar */}
      {p && review && decidable && (
        <div className="fixed inset-x-0 bottom-0 border-t-[0.5px] border-line bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur-[12px]" data-testid="decision-bar">
          {/* Figma O9 169:687: glass bar — Not a fit · Maybe quiet, Shortlist Primary, Message as a link. */}
          {/* Wraps when the phone's text is enlarged: Shortlist takes its own row and the other two share theirs. At normal size Shortlist takes the free width. */}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setDeclining(true)} disabled={review.status === 'rejected'} className="flex h-[52px] shrink-0 grow items-center whitespace-nowrap px-3.5 justify-center rounded-full bg-surface-subtle text-[16px] font-semibold text-status-danger disabled:opacity-40">{t('applicantReview.decision.notAFit')}</button>
            <button type="button" onClick={() => decide('maybe')} disabled={review.status === 'maybe'} className="flex h-[52px] shrink-0 grow items-center whitespace-nowrap px-3.5 justify-center rounded-full bg-surface-subtle text-[16px] font-semibold text-ink-1 disabled:opacity-40">{t('applicantReview.decision.maybe')}</button>
            <button type="button" onClick={() => decide('shortlisted')} disabled={review.status === 'shortlisted'} className="flex h-[52px] min-w-max flex-[9999_1_0%] items-center justify-center whitespace-nowrap rounded-full bg-hockia-primary px-2 text-[16px] font-semibold text-white disabled:opacity-40">
              {t('applicantReview.decision.shortlist')}
            </button>
          </div>
          <button type="button" onClick={() => void message()} className="mt-1 flex min-h-10 w-full items-center justify-center text-secondary font-semibold text-hockia-primary">
            {t('applicantReview.messageName', { name: firstName })}
          </button>
        </div>
      )}
      {/* Road to signing bar (D4.1): "…" · Message · the next step. */}
      {p && review && onRoad && (
        <div className="fixed inset-x-0 bottom-0 border-t-[0.5px] border-line bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur-[12px] flex flex-wrap items-center gap-2.5" data-testid="road-bar">
          {menu.length > 0 && (
            <button type="button" onClick={() => setSheet('menu')} aria-label={t('applicantReview.moreActions')} className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-surface-subtle text-ink-1" data-testid="road-more">
              <MoreHorizontal className="h-5 w-5" strokeWidth={2} />
            </button>
          )}
          <button type="button" onClick={() => void message()} className="flex h-[52px] shrink-0 grow items-center justify-center whitespace-nowrap rounded-full bg-surface-subtle px-5 text-[16px] font-semibold text-ink-1">{t('applicantReview.message')}</button>
          {/* Same rule as the decision bar: with enlarged text the violet button takes its own row and keeps its words on one line. */}
          {mainAction ? (
            <button
              type="button"
              onClick={() => setSheet(mainAction === 'mark_signed' ? 'sign' : 'offer')}
              disabled={mainAction === 'edit_offer' && !liveOffer}
              className="flex h-[52px] min-w-max flex-[9999_1_0%] items-center justify-center whitespace-nowrap rounded-full bg-hockia-primary px-3 text-[16px] font-semibold text-white disabled:opacity-60"
              data-testid="road-main"
            >
              <span>{mainAction === 'make_offer' ? t('applicantReview.road.makeOffer') : mainAction === 'edit_offer' ? t('applicantReview.road.editOffer') : t('applicantReview.road.markSigned')}</span>
            </button>
          ) : waitingLine ? (
            <span className="flex min-h-12 min-w-[11rem] flex-[9999_1_0%] items-center justify-center rounded-[20px] bg-surface-grouped px-3 py-1.5 text-center text-secondary font-semibold leading-[17px] text-ink-2" data-testid="road-waiting">
              <span className="break-words">{waitingLine}</span>
            </span>
          ) : null}
        </div>
      )}
      {p && review && !decidable && !onRoad && (
        <div className="fixed inset-x-0 bottom-0 border-t-[0.5px] border-line bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur-[12px] flex items-center gap-2 text-secondary text-ink-2" data-testid="closed-application-note">
          <Lock className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={2} /> {closedApplicationNote(review.status, firstName)}
          <button type="button" onClick={() => void message()} className="ml-auto shrink-0 font-semibold text-hockia-primary">{t('applicantReview.message')}</button>
        </div>
      )}

      {overlays}
      <UndoToast aboveBar />
    </div>
  )
}
