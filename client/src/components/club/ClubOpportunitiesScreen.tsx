import { forgetOwnText } from '@/lib/ownTextStore'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight, Info, MoreHorizontal, Plus } from 'lucide-react'
import { categoryFamily, CATEGORY_DOT_ON_PHOTO_CLASSES } from '@/lib/opportunityCopy'
import { midSentence } from '@/lib/midSentence'
import { GlassChip, RoleCover } from '@/components/opportunities/RoleCover'
import { useOwnerCrest, type OwnerCrest } from '@/hooks/useOwnerCrest'
import { usePressSpring } from '@/hooks/usePressSpring'
import { HeaderBell } from '@/components/nav/HeaderBell'
import { LargeTitleBar } from '@/components/ui/LargeTitleBar'
import { DrawerAvatarButton } from '@/components/nav/NavDrawer'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useAuthStore } from '@/lib/auth'
import { useRoleShortlist, useScoutingContext } from '@/hooks/useScouting'
import { useRecruitingViewKind } from '@/hooks/useRecruitingContext'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { dropKeptRole, useClubRoles, type ClubRole, type ClubRolesData } from '@/hooks/useClubRoles'
import { formatDurationText, genderPill, ownRoleNames, rolePostedAt } from '@/lib/opportunityCopy'
import { closedBreakdown, oldestWaitingRoleId, waitingNotice } from '@/lib/clubRecruiting'
import { shortDayOf } from '@/lib/signing'
import { isFirstRunOpportunities } from '@/lib/clubEdit'
import { cn } from '@/lib/utils'
import { RoleActions } from './RoleActions'
import { RoleOutcomePill } from './RoleOutcomePill'
import { useKeptState } from '@/hooks/useKeptState'
import { useYourReplies } from '@/hooks/useYourReplies'
import { yourRepliesCopy } from '@/lib/yourReplies'
import { ClubRoleCardSkeleton } from '@/components/ScreenSkeletons'
import { tClub, useClubT } from '@/i18n/ns/club'
import { RoleOutcomePrompt } from './RoleOutcomePrompt'
import { StillOpenPrompt } from './StillOpenPrompt'
import { ReportProblemLink } from '@/components/ReportProblemLink'
import { startCreate } from '@/components/create/createStartStore'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useToastStore } from '@/lib/toast'


/**
 * The club's Opportunities tab (Figma 04 Club · Opportunities — club v2,
 * 324:264; DEV NOTE 327:547). Open / Closed roles; an amber notice only when
 * applications are waiting (time-sensitive: the oldest closes after
 * expiry_days); each role card carries its pipeline, the grey count of
 * applications that closed without a reply, and "Review N applicants".
 * Applicant counts live here, on the club's own surface only.
 */
/** Drafts is a phone segment only, shown while at least one draft exists (Addendum 6, export 44). */
type Segment = 'open' | 'drafts' | 'closed'
/** The list each history entry was left on, so Back returns to it. */
const SEGMENTS = new Map<string, Segment>()

// Dates read day first app-wide ("2 Oct"), the one format the signing road uses.
const monthDay = (iso: string | null | undefined) => shortDayOf(iso)

function whenLine(r: ClubRole): string {
  const from = r.start_date ? tClub('clubRoles.starts', { date: monthDay(r.start_date) }) : tClub('clubRoles.startsNow')
  return [from, formatDurationText(r.duration_text)].filter(Boolean).join(', ')
}

/** Draft card (Figma O5 162:542): dashed outline; Draft pill, Continue and "…"
 *  (delete, export 32: confirm, Destructive "Delete draft", "Keep it"), then the title at full width. */
function DraftCard({ role, onContinue, onChanged }: { role: ClubRole; onContinue: () => void; onChanged: () => void }) {
  const t = useClubT()
  const addToast = useToastStore((s) => s.addToast)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const { title, detail } = ownRoleNames(role)
  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      // Drafts only: a posted opportunity is closed, never deleted from here.
      const { error } = await supabase.from('opportunities').delete().eq('id', role.id).eq('club_id', role.club_id).eq('status', 'draft')
      if (error) throw error
      dropKeptRole(role.id)
      forgetOwnText(role.club_id, role.id)
      setConfirming(false)
      addToast(t('clubRoles.deleted'), 'success')
      onChanged()
    } catch (err) {
      logger.error('[ClubOpportunities] delete draft failed', err)
      addToast(t('clubRoles.deleteFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="flex w-full flex-col gap-1.5 self-start rounded-[24px] border border-dashed border-line px-4 py-3.5" data-testid="club-draft-card">
      <div className="flex items-center gap-2">
        <span className="mr-auto shrink-0 rounded-full bg-surface-muted px-2 py-[3px] text-caption font-semibold text-ink-2">{t('clubRoles.draft')}</span>
        <button type="button" onClick={onContinue} className="-my-3 flex min-h-[44px] shrink-0 items-center pl-2 text-[16px] font-semibold leading-[21px] text-brand-primary">{t('clubRoles.continue')}</button>
        <button type="button" onClick={() => setConfirming(true)} aria-label={t('clubRoles.draftMore', { title })} aria-haspopup="dialog" className="-my-3 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2" data-testid="club-draft-more">
          <MoreHorizontal className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <h3 className="line-clamp-2 break-words text-[16px] font-semibold leading-[21px] text-ink-1">{title}</h3>
      {detail && <p className="text-secondary text-ink-2">{detail}</p>}
      <p className="text-secondary text-ink-2">{t('clubRoles.draftHint')}</p>
      <BottomSheet open={confirming} onClose={() => { if (!busy) setConfirming(false) }} ariaLabel={t('clubRoles.deleteTitle')} initialFocus="panel">
        <div className="flex flex-col gap-3 px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-1" data-testid="delete-draft-sheet">
          <h2 className="text-[20px] font-bold leading-[25px] text-ink-1">{t('clubRoles.deleteTitle')}</h2>
          <p className="text-row text-ink-2">{t('clubRoles.deleteBody', { title })}</p>
          <button type="button" onClick={() => void remove()} disabled={busy} className="flex h-[52px] items-center justify-center rounded-full bg-status-danger text-body font-semibold text-white disabled:opacity-60" data-testid="delete-draft-confirm">{t('clubRoles.deleteConfirm')}</button>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="flex h-[52px] items-center justify-center rounded-full border border-line bg-white text-body font-semibold text-ink-1" data-testid="delete-draft-keep">{t('clubRoles.deleteKeep')}</button>
        </div>
      </BottomSheet>
    </article>
  )
}

/**
 * Role card (Figma O5 162:486 / O5b 166:654): an 88 pt cover band in the
 * club's colours with the category chip and the "…" actions, the title, a
 * meta line, three big pipeline figures (To review in brand when > 0), the
 * grey closed-without-reply note and "Review N applicants" — Primary while
 * a reply is owed, quiet otherwise. Closed roles lead with their outcome
 * pill ("Filled through Hockia" positive, the rest neutral).
 */
function RoleCard({ role, expiryDays, cover, onOpen, onReview, onChanged, onEdit, onPostAgain }: { role: ClubRole; expiryDays: number; cover: OwnerCrest; onOpen: () => void; onReview: () => void; onChanged: () => void; onEdit?: () => void; onPostAgain?: () => void }) {
  const press = usePressSpring<HTMLButtonElement>()
  const t = useClubT()
  const pill = genderPill(role.gender)
  const family = categoryFamily(role.gender)
  const p = role.pipeline
  const open = role.status === 'open'
  const names = ownRoleNames(role)
  const meta = [
    t('clubRoles.posted', { date: monthDay(rolePostedAt(role)) }),
    open ? midSentence(whenLine(role)) : role.closed_at ? midSentence(t('clubRoles.closedOn', { date: monthDay(role.closed_at) })) : null,
    role.location_city?.trim() || null,
  ].filter(Boolean).join(', ')
  const stat = (value: number, label: string, accent = false) => {
    const lit = accent && value > 0
    return (
      <div className={cn('flex flex-1 flex-col items-start rounded-[12px] py-2.5 pl-3', lit ? 'bg-brand-soft text-brand-primary' : 'bg-surface-subtle')}>
        <span className={cn('text-figure tabular-nums', lit ? 'text-brand-primary' : 'text-ink-1')}>{value}</span>
        <span className={cn('text-caption', lit ? 'text-brand-primary' : 'text-ink-2')}>{label}</span>
      </div>
    )
  }
  const reviewLabel = open && p.toReview > 0 ? t('clubRoles.review', { count: p.toReview }) : p.total > 0 ? t('clubRoles.viewApplicants') : open ? t('clubRoles.noApplicants') : t('clubRoles.noApplicantsClosed')
  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-[24px] border border-line bg-white shadow-[0_4px_16px_rgba(0,0,0,0.05)] lg:transition-[transform,box-shadow] lg:duration-200 lg:hover:-translate-y-0.5 lg:hover:shadow-[0_12px_24px_rgba(15,15,20,0.1)]" data-testid="club-role-card" data-status={role.status}>
      <RoleCover coverUrl={role.cover_url} crestUrl={cover.crestUrl} palette={cover.palette} scrim="band" className="h-[88px]">
        {pill && family && <span className="absolute left-3 top-3"><GlassChip dotClass={CATEGORY_DOT_ON_PHOTO_CLASSES[family]}>{pill.label}</GlassChip></span>}
        <span className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full text-white backdrop-blur-[8px]" style={{ backgroundColor: 'rgba(0,0,0,0.32)' }}>
          <RoleActions role={role} onChanged={onChanged} onEdit={onEdit} onPostAgain={onPostAgain} className="relative before:absolute before:content-[''] before:-inset-1.5 flex h-8 w-8 items-center justify-center rounded-full text-white" />
        </span>
      </RoleCover>
      <div className="flex flex-1 flex-col gap-1 px-4 pb-4 pt-3.5">
        {!open && <RoleOutcomePill role={role} className="mb-1 self-start" />}
        <h3 className="break-words text-body font-semibold text-ink-1">
          {/* The title is the button; its tap area covers the card down to the figures. */}
          <button type="button" onClick={onOpen} className="max-w-full text-left after:absolute after:inset-0 after:content-['']" data-testid="role-open"><span className="line-clamp-2">{names.title}</span></button>
        </h3>
        {names.detail && <p className="text-secondary text-ink-2" data-testid="club-role-position">{names.detail}</p>}
        <p className="text-secondary text-ink-2">{meta}</p>
        <button type="button" onClick={onReview} className="relative flex gap-2 pt-3 text-left" aria-label={t('clubRoles.openApplicantsAria', { title: names.title })}>
          {stat(p.toReview, t('clubRoles.stat.toReview'), open)}
          {stat(p.shortlisted, t('clubRoles.stat.shortlisted'))}
          {stat(p.declined, t('clubRoles.stat.notFit'))}
        </button>
        {closedBreakdown(p, expiryDays) && (
          <p className="flex items-center gap-1.5 pt-1 text-caption text-ink-3" data-testid="role-closed-breakdown">
            <Info className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            {closedBreakdown(p, expiryDays)}
          </p>
        )}
        <span aria-hidden="true" className="h-3 shrink-0" />
        {/* Primary only while this role owes a reply (Figma O5); quiet otherwise. */}
        <button ref={press.ref} type="button" onClick={onReview} {...press.handlers} data-testid="role-review-button" className={cn('relative mt-auto flex h-11 items-center justify-center rounded-full text-[16px] font-semibold leading-[21px] [transform-origin:center]', open && p.toReview > 0 ? 'bg-brand-primary text-white' : 'bg-surface-subtle text-ink-1')}>
          {reviewLabel}
        </button>
      </div>
    </article>
  )
}

/**
 * First run (Figma 04 Club D1.25, DEV NOTE 368:1093): a club with no roles
 * yet. One clear action, Post a role, and a way to start scouting before
 * posting. No segmented control, no waiting notice, no counters.
 */
function FirstRunOpportunities({ cover, onPostRole, onFindPlayers }: { cover: OwnerCrest; onPostRole: () => void; onFindPlayers: () => void }) {
  const t = useClubT()
  return (
    <div className="flex flex-col px-4" data-testid="club-opportunities-first-run">
      {/* Figma O8 164:663: a cover in the club's colours shows what a posted role will look like. */}
      <RoleCover crestUrl={cover.crestUrl} palette={cover.palette} scrim="none" className="mt-2 h-[196px] rounded-[24px]">
        <span aria-hidden="true" className="absolute bottom-8 left-4 h-4 w-[170px] rounded-full bg-white/60" />
        <span aria-hidden="true" className="absolute bottom-[14px] left-4 h-3 w-[110px] rounded-full bg-white/45" />
      </RoleCover>
      <h2 className="mt-6 text-title text-ink-1">{t('clubRoles.firstRun.title')}</h2>
      <p className="mt-2 text-[16px] leading-[22px] text-ink-2">{t('clubRoles.firstRun.body')}</p>
      <button type="button" onClick={onPostRole} className="mt-5 flex h-[52px] w-full items-center justify-center rounded-full bg-brand-primary text-[16px] font-semibold text-white">
        {t('clubRoles.firstRun.post')}
      </button>
      <p className="mt-4 text-center text-secondary text-ink-2">{t('clubRoles.firstRun.notReady')}</p>
      <button type="button" onClick={onFindPlayers} className="mt-2 h-11 text-[16px] font-semibold text-brand-primary">{t('clubRoles.firstRun.findPlayers')}</button>
    </div>
  )
}

/**
 * The recruiter's roles — everything under the title on the club's
 * Opportunities tab: Open / Closed, the amber waiting notice, the role cards
 * with their pipeline and "Review N applicants", then Find players and
 * Shortlist. The owner is whoever posted the roles: a club, or a coach who
 * recruits for their team (Coach v2 · My roles, Figma D6.4 377:1814 — "the
 * Club v2 component with owner = coach"). The host passes the owner's roles
 * and decides where posting and editing go; nothing here reads the role.
 */
export interface RecruiterRolesProps {
  data: ClubRolesData
  /** Post a role (the "+" lives in the host's header). */
  onPostRole: () => void
  /** Continue a draft / edit a role. Default: the club's phone editor. */
  onEditRole?: (role: ClubRole) => void
  /** Club speed CS3 · Post again from a closed role. Default: a club on its phone opens Post a role prefilled. */
  onPostAgainRole?: (role: ClubRole) => void
  /** Where the applicant screens return to. */
  from?: string
  /** 'always' = the club tab; 'when-closed' = only once a closed role exists
   *  (Coach v2 · My roles sits under the page's own segmented control). */
  statusSegment?: 'always' | 'when-closed'
  /** Parent label the Shortlist screen's back button names. */
  parentLabel?: string
  /** 'desktop' = Figma D3 195:889: a header row (title + subtitle, Open|Closed,
   *  "+ Post a role" Primary), full-width waiting notice, role cards three
   *  across (two under 1200) with the draft in the grid, scouting rows below. */
  layout?: 'phone' | 'desktop'
  /** Desktop header copy (title defaults to "Opportunities"; null = controls only, the host owns the title). */
  title?: string | null
  subtitle?: string | null
}

export function RecruiterRoles({ data, onPostRole, onEditRole, onPostAgainRole, from = '/opportunities', statusSegment = 'always', parentLabel: parentLabelProp, layout = 'phone', title: titleProp, subtitle = null }: RecruiterRolesProps) {
  const t = useClubT()
  const parentLabel = parentLabelProp ?? t('clubRoles.opportunities')
  const title = titleProp === undefined ? t('clubRoles.opportunities') : titleProp
  const desktop = layout === 'desktop'
  const navigate = useNavigate()
  const location = useLocation()
  const [segment, setSegmentState] = useState<Segment>(() => SEGMENTS.get(location.key) ?? 'open')
  const setSegment = useCallback((next: Segment) => { SEGMENTS.set(location.key, next); setSegmentState(next) }, [location.key])
  const owner = useAuthStore((s) => s.profile)
  const cover = useOwnerCrest(owner)
  const highlight = (location.state as { highlight?: string } | null)?.highlight ?? null
  // Land on Opportunities with the role just posted or saved on top (DEV NOTE 330:781).
  // Phone: drafts get their own segment (Addendum 6, export 44); web keeps them in the Open grid.
  const drafts = useMemo(() => (desktop ? [] : data.open.filter((r) => r.status === 'draft')), [desktop, data.open])
  const hasDrafts = drafts.length > 0
  const shown: Segment = segment === 'drafts' && !hasDrafts ? 'open' : segment
  // A draft just saved lands on Drafts, with it on top.
  const landedOnDraft = useRef(false)
  useEffect(() => {
    if (landedOnDraft.current || !highlight || !drafts.some((r) => r.id === highlight)) return
    landedOnDraft.current = true
    setSegment('drafts')
  }, [highlight, drafts, setSegment])
  const roles = useMemo(() => {
    const list = shown === 'closed' ? data.closed : shown === 'drafts' ? drafts : desktop ? data.open : data.open.filter((r) => r.status !== 'draft')
    if (!highlight) return list
    const hit = list.find((r) => r.id === highlight)
    return hit ? [hit, ...list.filter((r) => r.id !== highlight)] : list
  }, [shown, desktop, data.open, data.closed, drafts, highlight])
  const postRole = onPostRole
  const editRole = (r: ClubRole) => (onEditRole ? onEditRole(r) : navigate(`/dashboard/opportunities/${r.id}/edit`))
  // "Open · N" counts published open roles only — drafts are listed under Open
  // but aren't open (same number as desktop's "Published").
  const publishedOpen = data.open.filter((r) => r.status === 'open').length
  // "Shortlist · N" = the list for the ACTIVE role (the one Shortlist opens on;
  // with no context, the no-context list) — same hook, same number.
  // Only PLAYER roles rank players here (round 6): a coach-role context
  // stays stored for the Coaches tab.
  useRecruitingViewKind('player')
  const scouting = useScoutingContext()
  const scoutRoleId = scouting.ctx?.type === 'opportunity' ? scouting.ctx.opportunity_id : null
  const activeShortlist = useRoleShortlist(scouting.ctx, scoutRoleId, scouting.roleTitle)
  // Find players, ranked for this role (DEV NOTE 327:554): with one open player role, that role.
  const playerRoles = data.open.filter((r) => r.status === 'open' && r.opportunity_type === 'player')
  const findPlayersPath = playerRoles.length === 1 ? `/dashboard/find-players?role=${playerRoles[0].id}` : '/dashboard/find-players'

  const pending = useMemo(() => data.open.flatMap((r) => r.pendingAppliedAt), [data.open])
  const notice = waitingNotice(pending, data.expiryDays)
  const replies = useYourReplies(owner?.id)
  const rolesWithPending = data.open.filter((r) => r.pipeline.toReview > 0)
  const applicantsPath = (id: string) => `/dashboard/opportunities/${id}/applicants`
  // The notice talks about the oldest application waiting ("The oldest closes
  // in N days"): the tap opens that opportunity's applicants, however many
  // opportunities have someone waiting (fault 56; with two or more it used
  // to select the segment already on screen, so nothing happened).
  const openNotice = () => {
    const id = oldestWaitingRoleId(data.open)
    if (id) navigate(applicantsPath(id), { state: { from } })
  }

  const firstRun = isFirstRunOpportunities(data.loading, data.open, data.closed)

  const showSegment = statusSegment === 'always' || data.closed.length > 0 || hasDrafts
  const segmentOptions: { value: Segment; label: string; count: number }[] = [
    { value: 'open', label: t('clubRoles.segment.open'), count: publishedOpen },
    ...(hasDrafts ? [{ value: 'drafts' as const, label: t('clubRoles.segment.drafts'), count: drafts.length }] : []),
    { value: 'closed', label: t('clubRoles.segment.closed'), count: data.closed.length },
  ]
  // At most one prompt above the list, in this order (Addendum 6): applications
  // waiting, then "Is this one still open?", then "Closed. Did you fill it?".
  // A prompt held back waits for a later visit. "Your replies" is information, not a prompt.
  const waitingShown = shown === 'open' && Boolean(notice)
  const [stillOpenShowing, setStillOpenShowing] = useKeptState(`stillOpenShowing:${owner?.id}`, false)
  const stillOpenHeld = shown !== 'open' || waitingShown
  const outcomeHeld = shown === 'drafts' || waitingShown || (!stillOpenHeld && stillOpenShowing)

  if (firstRun) {
    // Find players now opens Find players with "No context" active.
    const first = <FirstRunOpportunities cover={cover} onPostRole={postRole} onFindPlayers={() => navigate('/dashboard/find-players?context=none')} />
    return desktop ? <div className="mx-auto max-w-[520px] pt-6" data-testid="club-opportunities-desktop">{first}</div> : first
  }

  return (
    <>
      {desktop ? (
        <div className="mb-6 flex items-center gap-4" data-testid="club-opportunities-desktop-header">
          <div className="min-w-0 flex-1">
            {title && <h1 className="text-[34px] font-bold leading-[41px] tracking-[-0.015em] text-ink-1">{title}</h1>}
            {subtitle && <p className={cn('text-[16px] leading-[22px] text-ink-2', title && 'mt-1')}>{subtitle}</p>}
          </div>
          {showSegment && (
            <div className="shrink-0">
              <SegmentedControl<Segment>
                ariaLabel={t('clubRoles.statusAria')}
                value={shown}
                onChange={setSegment}
                className="[&_button]:whitespace-nowrap [&_button]:px-4"
                options={segmentOptions}
              />
            </div>
          )}
          {/* One Primary per screen (audit B6): while a reply is owed the
              Primary is the role card's "Review N applicants", so Post a role
              steps down to Tonal. */}
          <button type="button" onClick={postRole} className={cn('inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-5 text-[16px] font-semibold transition-colors', rolesWithPending.length > 0 ? 'bg-brand-soft text-brand-primary hover:bg-brand-soft-hover' : 'bg-brand-primary text-white hover:bg-brand-primary-hover')} data-testid="desktop-post-role" data-emphasis={rolesWithPending.length > 0 ? 'tonal' : 'primary'}>
            <Plus className="h-5 w-5" strokeWidth={2.2} /> {t('clubRoles.postOpportunity')}
          </button>
        </div>
      ) : showSegment && (
        <div className="px-4 pb-3.5 pt-1">
          <SegmentedControl<Segment>
            ariaLabel={t('clubRoles.statusAria')}
            value={shown}
            onChange={setSegment}
            options={segmentOptions}
          />
        </div>
      )}

      {waitingShown && notice && (
        <div className={desktop ? 'pb-5' : 'px-4 pb-3.5'}>
          {/* Amber only because the viewer must act (Figma O5 162:477). */}
          <button type="button" onClick={openNotice} className="flex w-full items-center gap-3 rounded-[16px] bg-status-warning-soft py-3 pl-3.5 pr-3 text-left" data-testid="club-waiting-notice">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-status-warning text-secondary font-semibold text-white tabular-nums">{pending.length}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold leading-[19px] text-ink-1">{notice.title}</span>
              {notice.detail && <span className="block text-secondary text-ink-2">{notice.detail}</span>}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-4" strokeWidth={2} />
          </button>
        </div>
      )}

      {/* "Is this one still open?" Applications waiting go first (founder 2026-12-11), then this. */}
      <StillOpenPrompt recruiterId={owner?.id} open={data.open} onChanged={data.refresh} held={stillOpenHeld} onShowing={setStillOpenShowing} className={desktop ? 'mb-5 max-w-[560px]' : 'mx-4 mb-3.5'} />

      {/* Roles that closed on their own: did the recruiter fill the place? One per visit, private. */}
      <RoleOutcomePrompt recruiterId={owner?.id} closed={data.closed} held={outcomeHeld} className={desktop ? 'mb-5' : 'mx-4 mb-3.5'} />

      {shown === 'open' && replies && (
        <div className={desktop ? 'pb-5' : 'px-4 pb-3.5'}>
          {/* Figma 05 CS8 205:5742: neutral surface, the club's own last 30 days, from 5 applicants. */}
          <div className="flex flex-col gap-2 rounded-[16px] bg-surface-subtle px-4 py-3.5" data-testid="your-replies">
            <p className="text-caption font-semibold uppercase tracking-[0.48px] text-ink-2">{t('clubRoles.repliesHeading')}</p>
            <p className="text-[16px] font-semibold leading-[21px] text-ink-1">{yourRepliesCopy(replies).title}</p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={replies.total} aria-valuenow={replies.answered} aria-label={t('clubRoles.repliesAria')}>
              <div className="h-full rounded-full bg-brand-primary" style={{ width: `${Math.round((replies.answered / replies.total) * 100)}%` }} />
            </div>
            {yourRepliesCopy(replies).detail && <p className="text-secondary text-ink-2">{yourRepliesCopy(replies).detail}</p>}
          </div>
        </div>
      )}

      <div className={desktop ? 'flex flex-col gap-5' : 'flex flex-col gap-3.5 px-4'}>
        {!data.loading && roles.length === 0 && (
          shown === 'open' ? (
            <button type="button" onClick={postRole} className="flex h-[52px] w-full items-center justify-between rounded-card bg-surface-grouped px-4 text-row text-ink-2">
              {t('clubRoles.postRole')} <Plus className="h-4 w-4 text-hockia-primary" strokeWidth={2.2} />
            </button>
          ) : <p className="py-2 text-row text-ink-3">{t('clubRoles.noClosed')}</p>
        )}
        {/* First load: role-card skeletons in the same grid, so the cards land without a jump. */}
        {data.loading && roles.length === 0 && (desktop
          ? <div className="grid grid-cols-2 gap-4 min-[1200px]:grid-cols-3" data-testid="club-roles-loading"><ClubRoleCardSkeleton /><ClubRoleCardSkeleton /></div>
          : <div className="flex flex-col gap-3.5" data-testid="club-roles-loading"><ClubRoleCardSkeleton /><ClubRoleCardSkeleton /></div>)}
        {(() => {
          const cards = roles.map((r) => (r.status === 'draft'
            ? <DraftCard key={r.id} role={r} onContinue={() => editRole(r)} onChanged={data.refresh} />
            : <RoleCard key={r.id} role={r} expiryDays={data.expiryDays} cover={cover} onOpen={() => navigate(`/opportunities/${r.id}`)} onReview={() => navigate(applicantsPath(r.id), { state: { from } })} onChanged={data.refresh} onEdit={onEditRole ? () => onEditRole(r) : undefined} onPostAgain={onPostAgainRole ? () => onPostAgainRole(r) : undefined} />
          ))
          return desktop
            ? cards.length > 0 && <div className="grid grid-cols-2 gap-4 min-[1200px]:grid-cols-3" data-testid="club-role-grid">{cards}</div>
            : cards
        })()}

        {shown === 'open' && (
          <div className={cn('overflow-hidden rounded-[16px] bg-surface-subtle', desktop ? 'mt-2' : 'mt-1.5')} data-testid="club-scouting-group">
            <button type="button" onClick={() => navigate(findPlayersPath)} className="flex min-h-[48px] w-full items-center gap-2 py-3 pl-3.5 pr-3 text-left active:bg-surface-muted-pressed">
              <span className="flex-1 text-[16px] leading-[22px] text-ink-1">{t('clubRoles.findPlayers')}</span>
              <ChevronRight className="h-3.5 w-3.5 text-ink-4" strokeWidth={2} />
            </button>
            <div className="mx-3.5 h-[0.5px] bg-line" />
            <button type="button" onClick={() => navigate('/dashboard/shortlist', { state: { parent: parentLabel } })} className="flex min-h-[48px] w-full items-center gap-2 py-3 pl-3.5 pr-3 text-left active:bg-surface-muted-pressed">
              <span className="flex-1 text-[16px] leading-[22px] text-ink-1">{t('clubRoles.shortlist')}</span>
              <span className="text-[16px] leading-[22px] text-ink-3 tabular-nums" data-testid="club-shortlist-count">{activeShortlist.loading ? '' : activeShortlist.rows.length}</span>
              <ChevronRight className="h-3.5 w-3.5 text-ink-4" strokeWidth={2} />
            </button>
          </div>
        )}
        <ReportProblemLink surface="recruiter_roles" className="self-center" />
      </div>
    </>
  )
}

/** What the phone "+" last showed for each club in this visit to the app. */
const lastPlusTonal = new Map<string, boolean>()

export default function ClubOpportunitiesScreen() {
  const profile = useAuthStore((s) => s.profile)
  // The list opens as the club last saw it in this session, already drawn, and refreshes behind:
  // on Back, on the way out of the Post form and on a tap on the tab (fault 66).
  const data = useClubRoles(profile?.id)
  useScrollRestore(!data.loading)
  // While applicants wait, the screen's Primary is "Review N applicants", so
  // the "+" steps down to Tonal, as the desktop Post button does (fault 58).
  // While the opportunities load it keeps what it last showed, or Tonal when
  // nothing is known, so it never goes from solid to soft in front of the club.
  const waitingNow = data.open.some((r) => r.pipeline.toReview > 0)
  const clubId = profile?.id ?? null
  useEffect(() => { if (!data.loading && clubId) lastPlusTonal.set(clubId, waitingNow) }, [data.loading, clubId, waitingNow])
  const plusTonal = data.loading ? (clubId ? lastPlusTonal.get(clubId) : undefined) ?? true : waitingNow
  // "+" asks how to start: Hockia AI, post again or from scratch (one start sheet everywhere).
  const navigate = useNavigate()
  const postRole = () => startCreate('opportunity', navigate)
  const t = useClubT()
  return (
    <div className="min-h-screen bg-white pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-28 lg:hidden" data-testid="club-opportunities-screen">
      <LargeTitleBar
        title={t('clubRoles.opportunities')}
        leading={<DrawerAvatarButton />}
        trailing={(<>
          <HeaderBell />
          <button type="button" onClick={postRole} aria-label={t('clubRoles.postOpportunity')} className={cn('mr-[4px] flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full active:opacity-90', plusTonal ? 'bg-brand-soft text-brand-primary' : 'bg-brand-primary text-white')} data-testid="club-post-plus" data-emphasis={plusTonal ? 'tonal' : 'primary'}>
            <Plus className="h-6 w-6" strokeWidth={2.2} />
          </button>
        </>)}
      />
      <RecruiterRoles data={data} onPostRole={postRole} />
    </div>
  )
}
