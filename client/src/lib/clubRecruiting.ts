import { differenceInCalendarDays } from 'date-fns'
import { categoriesToDisplay } from '@/lib/hockeyCategories'
import { humanizeToken, roleLabel } from '@/lib/identity'
import { NO_REPLY_DAYS, STATUS_TONE_TEXT, noReplyTone } from '@/lib/statusTone'
import { tClub } from '@/i18n/ns/club'
import { withLazyText } from '@/lib/opportunityLazyText'

/**
 * Copy and arithmetic for the club's recruiting screens (Figma 04 Club ·
 * Opportunities 324:264, Applicants 324:411, Applicant review 326:319,
 * Decline 326:528). Everything here is CLUB-facing: fit and applicant counts
 * never reach a player surface.
 */

export const DEFAULT_EXPIRY_DAYS = 14
/** "Days left" turns amber at or below this (time-sensitive, per DEV NOTE). */
export const DAYS_LEFT_AMBER = 5

/** Days until a pending application closes: applied_at + expiry_days − today (never below 0). */
export function daysLeftToReply(appliedAt: string | null | undefined, expiryDays = DEFAULT_EXPIRY_DAYS, now = new Date()): number | null {
  if (!appliedAt) return null
  const d = new Date(appliedAt)
  if (Number.isNaN(d.getTime())) return null
  return Math.max(0, expiryDays - differenceInCalendarDays(now, d))
}

export function daysLeftLabel(days: number | null): string | null {
  if (days === null) return null
  if (days === 0) return tClub('recruitingCopy.closesToday')
  return tClub('recruitingCopy.daysLeft', { count: days })
}

export function isDaysLeftUrgent(days: number | null): boolean {
  return days !== null && days <= DAYS_LEFT_AMBER
}

/**
 * The club owes this pending application an answer soon: it closes within
 * DAYS_LEFT_AMBER days, or it has gone NO_REPLY_DAYS (14) without a reply.
 * Club-facing only — the same "No reply · 14d+" is grey for the player
 * (lib/statusTone noReplyTone).
 */
export function isClubReplyUrgent(appliedAt: string | null | undefined, daysLeft: number | null, now = new Date()): boolean {
  if (isDaysLeftUrgent(daysLeft)) return true
  if (!appliedAt) return false
  const d = new Date(appliedAt)
  return !Number.isNaN(d.getTime()) && differenceInCalendarDays(now, d) >= NO_REPLY_DAYS
}

/** Text colour for the club's reply-by line: amber when the club must act. */
export function clubReplyLineClass(urgent: boolean): string {
  return urgent ? `font-semibold ${STATUS_TONE_TEXT[noReplyTone('club')]}` : 'text-ink-3'
}

export type AppStatus = 'pending' | 'shortlisted' | 'maybe' | 'rejected' | 'no_response' | 'withdrawn' | string

/**
 * closed = no reply, role filled and withdrawn by the applicant — the Closed
 * chip. Since the D4 re-check (2026-10-02) clubs can read withdrawn
 * applications to their own roles, so they count here and in total; they
 * stay out of every "waiting" / live count (lib/clubInbox, useScouting).
 * noReply / filled / withdrawn split `closed` by why, so copy never calls a
 * withdrawn (or filled) application "closed without a reply" (QA 2 Oct).
 */
export interface Pipeline { toReview: number; shortlisted: number; maybe: number; declined: number; closed: number; noReply: number; filled: number; withdrawn: number; total: number }

export function pipelineOf(statuses: AppStatus[]): Pipeline {
  const p: Pipeline = { toReview: 0, shortlisted: 0, maybe: 0, declined: 0, closed: 0, noReply: 0, filled: 0, withdrawn: 0, total: 0 }
  for (const s of statuses) {
    p.total += 1
    if (s === 'pending') p.toReview += 1
    else if (s === 'shortlisted') p.shortlisted += 1
    else if (s === 'maybe') p.maybe += 1
    else if (s === 'rejected') p.declined += 1
    else if (s === 'no_response') { p.closed += 1; p.noReply += 1 }
    else if (s === 'filled') { p.closed += 1; p.filled += 1 }
    else if (s === 'withdrawn') { p.closed += 1; p.withdrawn += 1 }
  }
  return p
}

/**
 * "1 withdrawn" / "2 closed without a reply after 14 days" / "2 closed without
 * a reply after 14 days · 1 withdrawn": each closed application is named by
 * why it closed. A role filled by someone else closes the rest ("1 closed
 * when the role was filled"). Null when nothing has closed.
 */
export function closedBreakdown(p: Pick<Pipeline, 'noReply' | 'filled' | 'withdrawn'>, expiryDays = DEFAULT_EXPIRY_DAYS): string | null {
  const parts: string[] = []
  if (p.noReply > 0) parts.push(tClub('recruitingCopy.closedNoReply', { count: p.noReply, days: expiryDays }))
  if (p.filled > 0) parts.push(tClub('recruitingCopy.closedFilled', { count: p.filled }))
  if (p.withdrawn > 0) parts.push(tClub('recruitingCopy.withdrawn', { count: p.withdrawn }))
  return parts.length ? parts.join(', ') : null
}

/**
 * The tail of the To review note: "… closes after 14 days — 1 has closed
 * without a reply on this role so far · 1 withdrawn". Only what has actually
 * closed without a reply is counted as such.
 */
export function toReviewClosedNote(p: Pick<Pipeline, 'noReply' | 'withdrawn'>): string | null {
  const parts: string[] = []
  if (p.noReply > 0) parts.push(tClub('recruitingCopy.closedSoFar', { count: p.noReply }))
  if (p.withdrawn > 0) parts.push(tClub('recruitingCopy.withdrawn', { count: p.withdrawn }))
  return parts.length ? parts.join(', ') : null
}

/**
 * The applicants header line: "3 applied since Sep 12" — "since" is the FIRST
 * application, i.e. the real applications window (a withdrawn applicant did
 * apply, so it counts). The role's published_at is re-stamped on every reopen
 * and created_at can predate publishing (drafts), so neither describes when
 * applications came in.
 */
export function appliedSinceLine(apps: { status: AppStatus; appliedAt: string | null }[], formatDay: (iso: string) => string | null, closed = false): string {
  const counted = apps
  if (!counted.length) return closed ? tClub('clubRoles.noApplicantsClosed') : tClub('recruitingCopy.noApplicants')
  const first = counted.map((a) => a.appliedAt).filter((x): x is string => Boolean(x)).sort()[0]
  const day = first ? formatDay(first) : null
  return day ? tClub('recruitingCopy.appliedSince', { count: counted.length, day }) : tClub('recruitingCopy.applied', { count: counted.length })
}

/** "3 applicants waiting for a reply" + "The oldest closes in 5 days if you don't answer." */
export function waitingNotice(pendingAppliedAt: (string | null)[], expiryDays = DEFAULT_EXPIRY_DAYS, now = new Date()): { title: string; detail: string | null } | null {
  const dates = pendingAppliedAt.filter((d): d is string => Boolean(d))
  if (dates.length === 0) return null
  const oldest = dates.reduce((a, b) => (new Date(a) < new Date(b) ? a : b))
  const days = daysLeftToReply(oldest, expiryDays, now)
  const title = tClub('recruitingCopy.waitingTitle', { count: dates.length })
  const detail = days === null ? null
    : days === 0 ? tClub('recruitingCopy.oldestClosesToday')
    : tClub('recruitingCopy.oldestClosesIn', { count: days })
  return { title, detail }
}

/**
 * The opportunity holding the oldest application still waiting for a reply,
 * read from the dates themselves, not from the order of the list (a
 * highlighted card can sit on top). Null when nobody is waiting.
 */
export function oldestWaitingRoleId(roles: { id: string; pendingAppliedAt: (string | null)[] }[]): string | null {
  let best: { id: string; at: number } | null = null
  for (const role of roles) {
    for (const date of role.pendingAppliedAt) {
      const at = date ? new Date(date).getTime() : NaN
      if (!Number.isNaN(at) && (!best || at < best.at)) best = { id: role.id, at }
    }
  }
  return best?.id ?? null
}

export type FitState = 'green' | 'yellow' | 'grey'
/** Fit chip: green "Strong fit", yellow "Possible fit", grey = no chip. */
export function fitChipLabel(state: FitState | null | undefined): string | null {
  if (state === 'green') return tClub('recruitingCopy.fitStrong')
  if (state === 'yellow') return tClub('recruitingCopy.fitPossible')
  return null
}

/**
 * compute_club_fit's target: "Men" / "Women" / "Mixed" (Figma D1.2). Never a
 * raw youth value — _target_accepts_category has no Boys/Girls branch and
 * _club_level_band would band Boys against the women's league. Player roles
 * can't be youth (DB CHECK, ruling 2026-09-25); a youth coach/staff role ranks
 * against the same side's pool, like recruitingTarget in lib/postRole.
 */
export function fitTarget(gender: string | null | undefined): 'Men' | 'Women' | 'Mixed' | null {
  if (!gender) return null
  const canonical: Record<string, 'Men' | 'Women' | 'Mixed'> = { men: 'Men', women: 'Women', mixed: 'Mixed', boys: 'Men', girls: 'Women' }
  return canonical[gender.trim().toLowerCase()] ?? null
}

export interface FitComponents {
  gender_match?: number
  competition_proximity?: number
  availability?: number
  recency?: number
  /** Round 5 (20260930100000_club_fit_position): present only when the role has
   *  a position. 1 = primary match, 0.5 = secondary, 0 = no match. */
  position_match?: number
  role_position?: string | null
  candidate_position?: string | null
  candidate_secondary_position?: string | null
  /** The person has no role of the opportunity's kind (compute_club_fit,
   *  two roles 2027-01): there is no fit to show. The other numbers are zeros
   *  that mean nothing. */
  not_applicable?: boolean
}

/**
 * A fit row from the server as the screens may use it: null when there is no
 * row, or when the server says fit does not apply. Every place that reads a fit
 * goes through this, so a "not applicable" answer can never be drawn as a
 * card, a badge or a line for Hockia AI.
 */
export function fitOrNull<T extends { components?: FitComponents | null }>(row: T | null | undefined): T | null {
  return row && row.components?.not_applicable !== true ? row : null
}
export interface FitRow { key: 'position' | 'category' | 'open' | 'active' | 'level'; label: string; ok: boolean; detail: string }

/** "Goalkeeper", "Head coach", "Other" (other_coach) — the role vocabulary. */
function fitPositionLabel(token: string | null | undefined): string | null {
  if (!token) return null
  if (token === 'other_coach' || token === 'other') return tClub('recruitingCopy.positionOther')
  if (token === 'strength_conditioning') return tClub('recruitingCopy.positionStrength')
  return humanizeToken(token)
}

/**
 * The Position row (founder ruling 2026-09-27): only when the role has a
 * position. Gender-neutral, no pronouns.
 */
export function fitPositionRow(c: FitComponents, coach = false): FitRow | null {
  if (typeof c.position_match !== 'number' || !c.role_position) return null
  const role = fitPositionLabel(c.role_position) ?? tClub('recruitingCopy.fit.thisPosition')
  const primary = fitPositionLabel(c.candidate_position)
  const label = coach ? tClub('recruitingCopy.fitCoach.position') : tClub('recruitingCopy.fit.position')
  if (coach) {
    const detail = c.position_match >= 1 ? tClub('recruitingCopy.fitCoach.positionMatch', { role })
      : c.position_match > 0 ? tClub('recruitingCopy.fitCoach.positionAlso', { primary: primary ?? label, role })
        : primary ? tClub('recruitingCopy.fitCoach.positionMiss', { primary, role }) : tClub('recruitingCopy.fitCoach.positionNone', { role })
    return { key: 'position', label, ok: c.position_match >= 1, detail }
  }
  if (c.position_match >= 1) return { key: 'position', label, ok: true, detail: tClub('recruitingCopy.fit.positionMatch', { role }) }
  if (c.position_match > 0) {
    return { key: 'position', label, ok: false, detail: primary ? tClub('recruitingCopy.fit.positionSecond', { primary, role }) : tClub('recruitingCopy.fit.positionSecondNoPrimary', { role }) }
  }
  return {
    key: 'position', label, ok: false,
    detail: primary ? tClub('recruitingCopy.fit.positionMiss', { primary, role }) : tClub('recruitingCopy.fit.positionNone', { role }),
  }
}

/** "Men’s", "Women’s", "Mixed", "Boys", "Girls" — the role's team, for Fit copy. */
export function roleTeamWord(gender: string | null | undefined): string | null {
  const g = gender?.trim().toLowerCase()
  if (g === 'men') return tClub('recruitingCopy.team.men')
  if (g === 'women') return tClub('recruitingCopy.team.women')
  if (g === 'mixed') return tClub('recruitingCopy.team.mixed')
  if (g === 'boys') return tClub('recruitingCopy.team.boys')
  if (g === 'girls') return tClub('recruitingCopy.team.girls')
  return null
}

/**
 * A CONFIRMED miss that compute_club_fit turns into "no chip" (grey): a wrong
 * position the profile does name (round 5 — goalkeeper / position-required
 * roles), or a playing category the role is not for (round 6 — women on a
 * Men’s role, men on a Women’s role). The profile Fit card still shows then,
 * without a chip, so the recruiter sees why.
 */
export function fitHasConfirmedMiss(c: FitComponents, playerCategory: string | null | undefined): boolean {
  if (c.not_applicable) return false
  const wrongPosition = c.position_match === 0 && !!c.candidate_position
  const wrongCategory = (c.gender_match ?? 0) < 1 && !!playerCategory
  return wrongPosition || wrongCategory
}

/**
 * The components of compute_club_fit as plain checks (DEV NOTE 327:563):
 * Position (when the role has one) + the original four.
 * Level names the missing side instead of ever showing 0%.
 */
export function fitRows(c: FitComponents, ctx: {
  roleGender: string | null
  playerCategoryLabel: string | null
  firstName: string
  lastActiveDays: number | null
  playerClub: string | null
  playerLeagueKnown: boolean
  /** The only league on the profile is the one the player typed (never counted for level). */
  playerLeagueSelfReported?: boolean
  clubLeagueKnown: boolean
  /** An opportunity to coach: the card talks about coaching. Absent = to play, as before. */
  coach?: { categories: string[] | null }
}): FitRow[] {
  const team = roleTeamWord(ctx.roleGender)
  const playerCategory = ctx.playerCategoryLabel ?? tClub('recruitingCopy.fit.category')
  const category: FitRow = {
    key: 'category', label: tClub('recruitingCopy.fit.category'), ok: (c.gender_match ?? 0) >= 1,
    detail: (c.gender_match ?? 0) >= 1
      ? (team ? tClub('recruitingCopy.fit.categoryMatchTeam', { category: playerCategory, team }) : tClub('recruitingCopy.fit.categoryMatch', { category: playerCategory }))
      // Round 6: a category mismatch is a no-chip miss — say what the role is for.
      : ctx.playerCategoryLabel
        ? (team ? tClub('recruitingCopy.fit.categoryMissTeam', { category: ctx.playerCategoryLabel, team }) : tClub('recruitingCopy.fit.categoryMiss', { category: ctx.playerCategoryLabel }))
        : tClub('recruitingCopy.fit.categoryNone'),
  }
  if (ctx.coach) {
    const list = ctx.coach.categories ?? []
    const any = list.includes('any')
    const categories = categoriesToDisplay(list)
    category.detail = any ? tClub('recruitingCopy.fitCoach.categoryAny')
      : !categories ? tClub('recruitingCopy.fitCoach.categoryNone')
        : category.ok
          ? (team ? tClub('recruitingCopy.fitCoach.categoryMatchTeam', { categories, team }) : tClub('recruitingCopy.fitCoach.categoryMatch', { categories }))
          : (team ? tClub('recruitingCopy.fitCoach.categoryMissTeam', { categories, team }) : tClub('recruitingCopy.fitCoach.categoryMatch', { categories }))
  }
  const open: FitRow = {
    key: 'open', label: ctx.coach ? tClub('recruitingCopy.fitCoach.open') : tClub('recruitingCopy.fit.open'), ok: (c.availability ?? 0) >= 0.6,
    detail: (c.availability ?? 0) >= 0.6 ? tClub('recruitingCopy.fit.openYes') : tClub('recruitingCopy.fit.openNo'),
  }
  // No "Active" row (founder ruling 2026-10-11: activity recency is never shown on profiles).
  const prox = c.competition_proximity ?? 0
  let levelDetail: string
  // Neutral wording — no pronouns on any club surface (founder ruling 2026-09-26).
  if (!ctx.playerLeagueKnown) {
    levelDetail = ctx.playerLeagueSelfReported
      ? tClub('recruitingCopy.fit.levelSelfReported')
      : ctx.playerClub
        ? tClub('recruitingCopy.fit.levelClubNoLeague', { club: ctx.playerClub })
        : tClub('recruitingCopy.fit.levelNoClub')
  } else if (!ctx.clubLeagueKnown) {
    levelDetail = tClub('recruitingCopy.fit.levelOwnUnknown')
  } else if (prox >= 0.75) {
    levelDetail = ctx.coach ? tClub('recruitingCopy.fitCoach.levelClose') : tClub('recruitingCopy.fit.levelClose')
  } else if (prox > 0) {
    levelDetail = ctx.coach ? tClub('recruitingCopy.fitCoach.levelFurther') : tClub('recruitingCopy.fit.levelFurther')
  } else {
    levelDetail = ctx.coach ? tClub('recruitingCopy.fitCoach.levelDifferent') : tClub('recruitingCopy.fit.levelDifferent')
  }
  const level: FitRow = { key: 'level', label: tClub('recruitingCopy.fit.level'), ok: prox >= 0.75, detail: levelDetail }
  const position = fitPositionRow(c, Boolean(ctx.coach))
  return position ? [position, category, open, level] : [category, open, level]
}

const DECLINE_REASON_KEYS = {
  position_filled: 'positionFilled',
  different_position: 'differentPosition',
  different_level: 'differentLevel',
  timing: 'timing',
  location: 'location',
  eligibility: 'eligibility',
  profile_incomplete: 'profileIncomplete',
  video_missing: 'videoMissing',
  other: 'other',
} as const

/** Short chip labels for the nine reason codes (Decline sheet, Figma 326:528). The code is saved; the label is read in the interface language. */
export const DECLINE_REASON_CHIPS: { code: string; label: string }[] = (Object.keys(DECLINE_REASON_KEYS) as (keyof typeof DECLINE_REASON_KEYS)[]).map((code) =>
  withLazyText({ code }, { label: () => tClub(`recruitingCopy.declineReason.${DECLINE_REASON_KEYS[code]}`) }))

/**
 * B2 · club reminders: the Last call email's "Decline with a kind note" opens
 * the applicant review with `?decline=1`. The Decline sheet opens with a
 * reason already picked so Hockia AI drafts the note straight away; the club
 * can change the reason (a new draft) or the note before anything is sent.
 * Only while the application can still be declined from the decision bar.
 */
export const DECLINE_DEEP_LINK_PARAM = 'decline'
export const DECLINE_DEEP_LINK_REASON = 'other'

export function wantsDeclineSheet(search: URLSearchParams | string): boolean {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const value = params.get(DECLINE_DEEP_LINK_PARAM)
  return value === '1' || value === 'true'
}

export function canOpenLinkedDecline(status: string | null | undefined, decidable: boolean): boolean {
  return decidable && status !== 'rejected'
}

export function decisionToast(firstName: string, status: 'shortlisted' | 'maybe' | 'rejected'): string {
  return status === 'shortlisted' ? tClub('recruitingCopy.toast.shortlisted', { name: firstName })
    : status === 'maybe' ? tClub('recruitingCopy.toast.maybe', { name: firstName })
    : tClub('recruitingCopy.toast.declined', { name: firstName })
}

/**
 * The role line on a list where everyone is a player (Find players, Shortlist,
 * Hockia suggests, applicants of a player opportunity): the positions alone,
 * because "Player" says nothing there. Falls back to the full line when there
 * is no position, or when the person is not a player.
 */
export function playerPositionsLine(p: { role: string | null; position: string | null; secondaryPosition: string | null }): string {
  if ((p.role ?? 'player') !== 'player' || !(p.position || p.secondaryPosition)) return personRoleLine(p)
  return [p.position, p.secondaryPosition].filter((v, i, a): v is string => Boolean(v) && a.indexOf(v) === i).map((v) => humanizeToken(v) ?? v).join(', ')
}

/** "Player, Midfielder, Defender" — the role line under every person row. */
export function personRoleLine(p: { role: string | null; position: string | null; secondaryPosition: string | null }): string {
  const positions = [p.position, p.secondaryPosition].filter((v, i, a): v is string => Boolean(v) && a.indexOf(v) === i).map((v) => humanizeToken(v) ?? v)
  return [roleLabel((p.role ?? 'player') as 'player'), ...positions].join(', ')
}

