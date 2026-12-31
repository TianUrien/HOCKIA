/**
 * Player-facing copy and styling rules for the Opportunities screens
 * (Figma 03 Player: Opportunities v2, Opportunity detail v2, My applications,
 * Opportunities DEV NOTE). Rules that never bend: no applicant counts, no
 * match scores, no level, no reply-time estimates. Apply = solid purple;
 * Applied = tinted with a check and never re-submittable.
 */
import { skillText } from '@/lib/skillText'
import type { LucideIcon } from 'lucide-react'
import {
  BenefitBonusesIcon, BenefitCarIcon, BenefitEducationIcon, BenefitEquipmentIcon, BenefitFlightsIcon, BenefitHousingIcon,
  BenefitInsuranceIcon, BenefitJobIcon, BenefitMealsIcon, BenefitPaidIcon, BenefitVisaIcon, InfoIcon,
  SkillDefensiveLeaderIcon, SkillDragFlickerIcon, SkillIndoorIcon, SkillPenaltyCornerIcon, SkillPlaymakerIcon,
  SkillPressingIcon, SkillSweeperKeeperIcon, SkillTargetForwardIcon, StickAndBallIcon, type HockiaIcon,
} from '@/components/icons/HockiaIcons'

/** A Lucide icon or one from the Hockia set (rebrand PR 4): same props. */
export type TileIcon = LucideIcon | HockiaIcon
import { differenceInCalendarDays } from 'date-fns'
import { dayFirst, parseDayFirst } from './dayFirst'
import type { Vacancy } from '@/lib/supabase'
import { intlLocale } from '@/i18n/format'
import { compensationLabel } from '@/lib/opportunityIntent'
import { humanizeToken, positionLabel } from '@/lib/identity'
import { APPLICATION_STATUS_LABELS, roleClosedLabel } from '@/lib/applicationStatus'
import { NO_REPLY_DAYS } from '@/lib/statusTone'
import { tOpportunities } from '@/i18n/ns/opportunities.core'
import { lazyTextRecord, withLazyText } from '@/lib/opportunityLazyText'

/** The title a post gets when the club writes none: "Midfielder", "Men's midfielder" (lib/postRole defaultTitle; always stored in English). */
export function isDefaultRoleTitle(title: string, position: string): boolean {
  const plain = title.trim().toLowerCase().replace(/’/g, "'").replace(/^(men's|women's|mixed|boys|girls) /, '')
  return plain === position.replace(/_/g, ' ').toLowerCase() || plain === (humanizeToken(position) ?? '').toLowerCase()
}

/**
 * An opportunity on its owner's own screens (cards, drafts, Applicants
 * header): the title the club wrote, with the position underneath, so two
 * posts for the same position can be told apart. With no title of its own,
 * the position is the title and there is no second line.
 */
export function ownRoleNames(v: { position: string | null; title: string | null; opportunity_type: string | null }): { title: string; detail: string | null } {
  const title = v.title?.trim() ?? ''
  const pos = v.opportunity_type === 'player' && v.position ? humanizeToken(v.position) : null
  if (!pos || !v.position) return { title, detail: null }
  return !title || isDefaultRoleTitle(title, v.position) ? { title: pos, detail: null } : { title, detail: pos }
}

/** The owner-side title alone (sheets, prompts, "…" menus). */
export function roleTitle(v: { position: string | null; title: string; opportunity_type: string | null }): string {
  return ownRoleNames(v).title
}

/**
 * A role's headline: the club's title (opportunities.title) first, then the
 * position (or coaching role) · team as the secondary line — "[QA] Midfielder
 * test" over "Midfielder · Men's". No counts, fit or level, ever.
 */
export function roleHeadline(v: { position: string | null; title: string | null; opportunity_type: string | null; gender?: string | null }): { title: string; detail: string | null } {
  const pos = v.position ? positionLabel(v.position) : null
  const team = genderPill(v.gender ?? null)?.label ?? null
  const detail = [pos, team].filter(Boolean).join(', ') || null
  const title = v.title?.trim() || detail || tOpportunities('role.fallbackTitle')
  return { title, detail }
}

export interface GenderPill { label: string; className: string }

/**
 * Team / category tag. Founder ruling 2026-10-04: every category (Men's,
 * Women's, Girls, Boys, Mixed) uses the one soft-purple Tag style — no pink /
 * blue by gender.
 */
function categoryLabel(gender: string | null | undefined): string | undefined {
  switch (gender) {
    case 'Women': return tOpportunities('category.women')
    case 'Men': return tOpportunities('category.men')
    case 'Girls': return tOpportunities('category.girls')
    case 'Boys': return tOpportunities('category.boys')
    case 'Mixed': return tOpportunities('category.mixed')
    default: return undefined
  }
}

/**
 * The team's own colour (palette of 2026-10-25): women #ab4832, men #137685,
 * mixed #3a3550, from the Figma category/* variables (tokens.css).
 * Girls and Boys follow the women's and men's palettes. These colours live in
 * chips, filter dots and the detail "Team" fact only — never a background.
 */
export type CategoryFamily = 'women' | 'men' | 'mixed'

export function categoryFamily(gender: string | null | undefined): CategoryFamily | null {
  switch (gender) {
    case 'Women': case 'Girls': return 'women'
    case 'Men': case 'Boys': return 'men'
    case 'Mixed': return 'mixed'
    default: return null
  }
}

const CATEGORY_TAG_CLASSES: Record<CategoryFamily, string> = {
  women: 'bg-category-women-soft text-category-women',
  men: 'bg-category-men-soft text-category-men',
  mixed: 'bg-category-mixed-soft text-category-mixed',
}

/** Filter dot / inline marker colour class for a category. Mixed is
 *  violet, as on the cards: its text colour read as a black dot, and the cards'
 *  lilac disappears on a light chip. */
export const CATEGORY_DOT_CLASSES: Record<CategoryFamily, string> = {
  women: 'bg-category-women', men: 'bg-category-men', mixed: 'bg-brand-primary',
}

/** The dot on a glass or dark tag over a photo (rebrand 2026-10-25,
 *  team-*-on-photo): lighter hues that stay visible on the scrim. */
export const CATEGORY_DOT_ON_PHOTO_CLASSES: Record<CategoryFamily, string> = {
  women: 'bg-category-women-dark', men: 'bg-category-men-dark', mixed: 'bg-category-mixed-dark',
}

export function categoryTagClass(gender: string | null | undefined): string | null {
  const fam = categoryFamily(gender)
  return fam ? CATEGORY_TAG_CLASSES[fam] : null
}

export function genderPill(gender: string | null | undefined): GenderPill | null {
  const label = categoryLabel(gender)
  const className = categoryTagClass(gender)
  return label && className ? { label, className } : null
}

/**
 * The team a role is for — Men's / Women's / Mixed / Boys / Girls — on player
 * AND coach roles (a coach is hired for a team too). Desktop cards and detail
 * use this; the phone reads the same words from genderPill / roleHeadline.
 */
export function roleTeamLabel(gender: string | null | undefined): string | null {
  return genderPill(gender)?.label ?? null
}

/**
 * duration_text as the reader should see it. The column holds free text
 * ("3 months", "Season March-September") and, from the old form, bare numbers
 * ("7", "3") that meant months. A bare integer becomes "N months"; anything
 * else is trimmed and shown as written. Empty → null. Founder ruling
 * 2026-09-23: no data migration, format on display; the Post-a-role picker
 * keeps new rows clean.
 */
export function formatDurationText(raw: string | null | undefined): string | null {
  const t = raw?.trim().replace(/\s+/g, ' ') ?? ''
  if (!t) return null
  // "6", and "6 months" / "6 meses" as a club typed it: shown in the reader's
  // language. Anything else is the club's own words.
  const months = /^(\d+)(?:\s*(?:months?|mes(?:es)?))?$/i.exec(t)
  if (months) {
    return tOpportunities('dates.months', { count: Number(months[1]) })
  }
  // The Post a role picker saves these two in English; read them in the reader's
  // language (same words as the picker, lib/postRole durationLabel).
  if (t === 'Full season') return tOpportunities('dates.fullSeason')
  if (t === 'Permanent') return tOpportunities('dates.permanent')
  return t
}

/** "16 Sep · 3 months" / "Starts immediately" — dates read day first app-wide (lib/dayFirst). */
export function whenLine(v: Pick<Vacancy, 'start_date' | 'duration_text'>, now = new Date()): string {
  const parts: string[] = []
  const start = dayFirst(v.start_date, { now })
  if (start) parts.push(start)
  const duration = formatDurationText(v.duration_text)
  if (duration) parts.push(duration)
  return parts.length ? parts.join(', ') : tOpportunities('dates.startsImmediately')
}

/** Detail header: "Starts 16 Sep 2026 · 3 months" (the header always carries the year). */
export function startsLine(v: Pick<Vacancy, 'start_date' | 'duration_text'>): string {
  const duration = formatDurationText(v.duration_text)
  const starts = v.start_date
    ? tOpportunities('dates.startsOn', { date: dayFirst(v.start_date, { year: 'always' }) ?? v.start_date })
    : tOpportunities('dates.startsImmediately')
  return duration ? `${starts}, ${duration}` : starts
}

/**
 * When a role counts as "posted" — the SAME date on every surface (club card,
 * player detail). created_at: it never moves, and it's what Opportunities
 * "Newest" sorts by (founder ruling 2026-08-13). published_at is re-stamped on
 * every reopen, so it would make a reopened role look new to one side only.
 */
export function rolePostedAt(v: Pick<Vacancy, 'created_at'>): string {
  return v.created_at
}

/**
 * "Posted 3 days ago · No deadline — closes when filled". A CLOSED role never
 * talks about deadlines or "closes when filled": "Posted 3 days ago · Closed 26 Sep 2026".
 */
function postedLabel(days: number): string {
  if (days <= 0) return tOpportunities('dates.postedToday')
  if (days === 1) return tOpportunities('dates.postedYesterday')
  return tOpportunities('dates.postedDaysAgo', { count: days })
}

export function postedLine(v: Pick<Vacancy, 'created_at' | 'application_deadline'> & { closed_at?: string | null }, now = new Date(), closed = false): string {
  const days = differenceInCalendarDays(now, new Date(rolePostedAt(v)))
  const posted = postedLabel(days)
  if (closed) {
    const c = dayFirst(v.closed_at, { year: 'always' })
    return `${posted}. ${c ? tOpportunities('dates.closedOn', { date: c }) : tOpportunities('dates.closed')}`
  }
  return `${posted}. ${deadlineLine(v)}`
}

/** Deadlines inside this many days read as a countdown (copy rule). */
export const DEADLINE_COUNTDOWN_DAYS = 14

/** Calendar days until a deadline (0 = today), or null without a readable one. */
export function deadlineDaysLeft(deadline: string | null | undefined, now = new Date()): number | null {
  const d = parseDayFirst(deadline ?? null)
  if (!d) return null
  return differenceInCalendarDays(d, now)
}

/**
 * THE deadline label (design audit 2026-10-21, A5; copy rule): "Closes today",
 * "Closes tomorrow", "Closes in N days" only at 14 days or fewer, otherwise
 * "Closes 13 Feb" (day first; the year only for a deadline close to a year away).
 * Null with no deadline or one already passed.
 */
export function closesLabel(deadline: string | null | undefined, now = new Date()): string | null {
  const days = deadlineDaysLeft(deadline, now)
  if (days === null || days < 0) return null
  if (days === 0) return tOpportunities('dates.closesToday')
  if (days === 1) return tOpportunities('dates.closesTomorrow')
  if (days <= DEADLINE_COUNTDOWN_DAYS) return tOpportunities('dates.closesInDays', { count: days })
  // The year only when the deadline is close to a year away ("Closes 13 Feb"
  // for next February; "Closes 2 Nov 2027" for one that far out).
  const day = dayFirst(deadline, { now, year: days > 330 ? 'always' : 'never' })
  return day ? tOpportunities('dates.closesOn', { date: day }) : null
}

/** The countdown only (≤ 14 days), for a line that already shows the date. */
export function closesSoonLabel(deadline: string | null | undefined, now = new Date()): string | null {
  const days = deadlineDaysLeft(deadline, now)
  if (days === null || days < 0 || days > DEADLINE_COUNTDOWN_DAYS) return null
  return closesLabel(deadline, now)
}

/** "Posted 3 days ago" alone: the role page shows the deadline in its chip and Apply-by tile only. */
export function postedOnlyLine(v: Pick<Vacancy, 'created_at'> & { closed_at?: string | null }, now = new Date(), closed = false): string {
  const days = differenceInCalendarDays(now, new Date(rolePostedAt(v)))
  const posted = postedLabel(days)
  if (closed) {
    const c = dayFirst(v.closed_at, { year: 'always' })
    return `${posted}. ${c ? tOpportunities('dates.closedOn', { date: c }) : tOpportunities('dates.closed')}`
  }
  return posted
}

export function deadlineLine(v: Pick<Vacancy, 'application_deadline'>): string {
  if (!v.application_deadline) return tOpportunities('dates.noDeadline')
  return tOpportunities('dates.applyBy', { date: dayFirst(v.application_deadline, { year: 'always' }) ?? v.application_deadline })
}

export interface BenefitTile { key: string; label: string; icon: TileIcon; tileClass: string; detail: string }

/** The nine package benefits (Figma Filters › Package), with the card tile tints.
 *  `label` and `detail` follow the interface language (read on use, lib/opportunityLazyText). */
export const BENEFIT_TILES: Record<string, BenefitTile> = {
  housing: withLazyText({ key: 'housing', icon: BenefitHousingIcon, tileClass: 'bg-accent-blue-soft text-accent-blue-ink' }, { label: () => tOpportunities('benefits.housing.label'), detail: () => tOpportunities('benefits.housing.detail') }),
  flights: withLazyText({ key: 'flights', icon: BenefitFlightsIcon, tileClass: 'bg-accent-cyan-soft text-accent-cyan-ink' }, { label: () => tOpportunities('benefits.flights.label'), detail: () => tOpportunities('benefits.flights.detail') }),
  job: withLazyText({ key: 'job', icon: BenefitJobIcon, tileClass: 'bg-accent-indigo-soft text-accent-indigo-ink' }, { label: () => tOpportunities('benefits.job.label'), detail: () => tOpportunities('benefits.job.detail') }),
  insurance: withLazyText({ key: 'insurance', icon: BenefitInsuranceIcon, tileClass: 'bg-accent-red-soft text-status-danger-strong' }, { label: () => tOpportunities('benefits.insurance.label'), detail: () => tOpportunities('benefits.insurance.detail') }),
  bonuses: withLazyText({ key: 'bonuses', icon: BenefitBonusesIcon, tileClass: 'bg-positive-soft text-positive' }, { label: () => tOpportunities('benefits.bonuses.label'), detail: () => tOpportunities('benefits.bonuses.detail') }),
  visa: withLazyText({ key: 'visa', icon: BenefitVisaIcon, tileClass: 'bg-accent-cyan-soft text-accent-cyan-ink' }, { label: () => tOpportunities('benefits.visa.label'), detail: () => tOpportunities('benefits.visa.detail') }),
  car: withLazyText({ key: 'car', icon: BenefitCarIcon, tileClass: 'bg-hockia-soft text-hockia-primary' }, { label: () => tOpportunities('benefits.car.label'), detail: () => tOpportunities('benefits.car.detail') }),
  equipment: withLazyText({ key: 'equipment', icon: BenefitEquipmentIcon, tileClass: 'bg-accent-teal-soft-2 text-accent-teal' }, { label: () => tOpportunities('benefits.equipment.label'), detail: () => tOpportunities('benefits.equipment.detail') }),
  meals: withLazyText({ key: 'meals', icon: BenefitMealsIcon, tileClass: 'bg-hockia-soft text-hockia-primary' }, { label: () => tOpportunities('benefits.meals.label'), detail: () => tOpportunities('benefits.meals.detail') }),
  education: withLazyText({ key: 'education', icon: BenefitEducationIcon, tileClass: 'bg-accent-indigo-soft text-accent-indigo-ink' }, { label: () => tOpportunities('benefits.education.label'), detail: () => tOpportunities('benefits.education.detail') }),
}

export const PACKAGE_FILTER_KEYS = ['paid', 'housing', 'flights', 'job', 'insurance', 'bonuses', 'visa', 'car', 'equipment'] as const
export type PackageFilterKey = (typeof PACKAGE_FILTER_KEYS)[number]

export const PACKAGE_FILTER_LABELS: Record<PackageFilterKey, string> = lazyTextRecord({
  paid: () => tOpportunities('filters.package.paid'),
  housing: () => tOpportunities('filters.package.housing'),
  flights: () => tOpportunities('filters.package.flights'),
  job: () => tOpportunities('filters.package.job'),
  insurance: () => tOpportunities('filters.package.insurance'),
  bonuses: () => tOpportunities('filters.package.bonuses'),
  visa: () => tOpportunities('filters.package.visa'),
  car: () => tOpportunities('filters.package.car'),
  equipment: () => tOpportunities('filters.package.equipment'),
})

export const SPECIALIST_TILE = { icon: StickAndBallIcon as TileIcon, tileClass: 'bg-hockia-soft text-hockia-primary' }

/** Specialist skill icons (Figma Assets › Icon/skill-*); unknown skills get the stick and ball. */
const SKILL_ICONS: Record<string, TileIcon> = {
  drag_flicker: SkillDragFlickerIcon, penalty_corner: SkillPenaltyCornerIcon, playmaker: SkillPlaymakerIcon,
  target_forward: SkillTargetForwardIcon, defensive_leader: SkillDefensiveLeaderIcon, sweeper_keeper: SkillSweeperKeeperIcon,
  pressing: SkillPressingIcon, indoor: SkillIndoorIcon,
}
export function specialistIcon(skill: string): TileIcon {
  return SKILL_ICONS[skill] ?? SPECIALIST_TILE.icon
}
// Requirements are information, never a call to act, so the tile is neutral (amber rule).
export const REQUIREMENT_TILE = { icon: InfoIcon as TileIcon, tileClass: 'bg-surface-muted text-ink-2' }

/** "Paid" / "Development" / "Compensation not stated". */
export function compensationText(v: Pick<Vacancy, 'compensation'>): string {
  return compensationLabel(v.compensation) ?? tOpportunities('benefits.compensationNotStated')
}

export function isPaid(v: Pick<Vacancy, 'compensation'>): boolean {
  const c = (v.compensation ?? '').toLowerCase()
  return c === 'paid' || c === 'either'
}

/** Which benefits a role offers, in Figma tile order. */
export function roleBenefits(v: Pick<Vacancy, 'benefits'>): BenefitTile[] {
  const order = Object.keys(BENEFIT_TILES)
  return (v.benefits ?? [])
    .map((b) => b.toLowerCase())
    .filter((b, i, arr) => BENEFIT_TILES[b] && arr.indexOf(b) === i)
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((b) => BENEFIT_TILES[b])
}

/**
 * Package item (Figma 470:1660) as the Card / Role (541:9107) shows it:
 * Benefit (the package colours), Skill (soft brand), Requirement (neutral —
 * information, never a call to act) and Note (subtle grey, a check).
 */
export type PackageItemType = 'benefit' | 'skill' | 'requirement' | 'note'
export interface PackageItem { key: string; type: PackageItemType; label: string; icon: TileIcon; tileClass: string }

export const PAID_TILE: BenefitTile = withLazyText({ key: 'paid', icon: BenefitPaidIcon, tileClass: 'bg-positive-soft text-positive' }, { label: () => tOpportunities('benefits.paid.label'), detail: () => tOpportunities('benefits.paid.detail') })
export const NOTE_TILE = { icon: InfoIcon as TileIcon, tileClass: 'bg-surface-muted text-ink-2' }
export function packageNotListed(): string {
  return tOpportunities('benefits.notListed')
}
export const MAX_CARD_PACKAGE_ITEMS = 6

/**
 * Up to six package items for a role card, in reading order: pay, benefits,
 * wanted skills, then the EU passport requirement (kept even when the row is
 * full). A role with nothing listed says so instead of showing an empty row.
 */
export function rolePackageItems(
  v: Pick<Vacancy, 'compensation' | 'benefits' | 'eu_passport_required'> & { specialist_skills_wanted?: string[] | null; work_visa_ok?: boolean | null },
  max = MAX_CARD_PACKAGE_ITEMS,
): PackageItem[] {
  const items: PackageItem[] = []
  const comp = (v.compensation ?? '').toLowerCase()
  if (comp === 'paid') items.push({ key: 'paid', type: 'benefit', label: PAID_TILE.label, icon: PAID_TILE.icon, tileClass: PAID_TILE.tileClass })
  else if (comp === 'either') items.push({ key: 'comp', type: 'note', label: tOpportunities('benefits.paidOrUnpaid'), ...NOTE_TILE })
  else if (comp) items.push({ key: 'comp', type: 'note', label: compensationText(v), ...NOTE_TILE })
  for (const b of roleBenefits(v)) items.push({ key: b.key, type: 'benefit', label: b.label, icon: b.icon, tileClass: b.tileClass })
  for (const s of (v.specialist_skills_wanted ?? []).slice(0, 2)) {
    items.push({ key: `skill-${s}`, type: 'skill', label: skillText(s) ?? s, icon: specialistIcon(s), tileClass: SPECIALIST_TILE.tileClass })
  }
  const requirement: PackageItem | null = v.eu_passport_required
    ? { key: 'eu-passport', type: 'requirement', label: tOpportunities('benefits.euPassport'), icon: REQUIREMENT_TILE.icon, tileClass: REQUIREMENT_TILE.tileClass }
    : v.work_visa_ok
      ? { key: 'eu-or-visa', type: 'requirement', label: tOpportunities('benefits.euOrVisa'), icon: REQUIREMENT_TILE.icon, tileClass: REQUIREMENT_TILE.tileClass }
      : null
  if (items.length === 0 && !requirement) return [{ key: 'not-listed', type: 'note', label: packageNotListed(), ...NOTE_TILE }]
  if (!requirement) return items.slice(0, max)
  return [...items.slice(0, max - 1), requirement]
}

// No amber here: amber is only for a viewer who must act (founder ruling
// 2026-09-26), and a player waiting on a club can't.
export type ApplicationTone = 'positive' | 'grey' | 'neutral'
export interface ApplicationStatusPill {
  label: string
  tone: ApplicationTone
  /** Pending for 14+ days on an open role — drives My applications'
   *  "No reply after two weeks?" hint (the pill itself stays grey). */
  waitingLong?: boolean
}

/**
 * Status words for My applications. "No reply · 16d" is a real status after
 * two weeks without an answer; it and every closed outcome are grey for the
 * player — no shame colours, no urgency the player can't act on.
 */
export function applicationStatusPill(
  status: string,
  appliedAt: string | null,
  roleOpen: boolean,
  now = new Date(),
): ApplicationStatusPill {
  const L = APPLICATION_STATUS_LABELS
  switch (status) {
    case 'shortlisted': return { label: L.shortlisted, tone: 'positive' }
    // "Replied" is not an outcome and the player can't act on it: grey, like
    // playerApplicationStatusBadge (lib/applicationStatus).
    case 'maybe': return { label: L.maybe, tone: 'grey' }
    case 'rejected': return { label: L.rejected, tone: 'grey' }
    case 'withdrawn': return { label: L.withdrawn, tone: 'grey' }
    case 'no_response': return { label: L.no_response, tone: 'grey' }
    case 'filled': return { label: L.filled, tone: 'grey' }
    // D4 · the road after Shortlist (the player's own status only).
    case 'offered': return { label: L.offered, tone: 'positive' }
    case 'accepted': return { label: L.accepted, tone: 'positive' }
    // The player must act: purple like every next step, never amber (amber
    // is the offer's open-until in its last 5 days only).
    case 'signed_pending_confirmation': return { label: L.signed_pending_confirmation, tone: 'neutral' }
    case 'signed': return { label: L.signed, tone: 'positive' }
    case 'offer_declined': return { label: L.shortlisted, tone: 'positive' }
    default: {
      if (!roleOpen) return { label: roleClosedLabel(), tone: 'grey' }
      const days = appliedAt ? differenceInCalendarDays(now, new Date(appliedAt)) : 0
      // The applicant waits on the club → grey; the club sees the same
      // state in amber (lib/statusTone noReplyTone).
      if (days >= NO_REPLY_DAYS) return { label: tOpportunities('status.noReplyDays', { days }), tone: 'grey', waitingLong: true }
      return { label: L.pending, tone: 'neutral' }
    }
  }
}

/**
 * What a role page shows once the role is closed (founder 2026-09-26): the
 * role itself stays readable but greyed with a "Closed" label and no Apply.
 * An applicant sees their OWN application (status, applied date, the club's
 * note); anyone else sees "This role is closed" and a way to open roles. The
 * publisher keeps their own view. Never other applicants or counts.
 */
export type ClosedRoleView = 'open' | 'applicant' | 'visitor' | 'publisher'
export function closedRoleView(o: { isClosed: boolean; hasApplied: boolean; isPublisher: boolean }): ClosedRoleView {
  if (!o.isClosed) return 'open'
  if (o.isPublisher) return 'publisher'
  return o.hasApplied ? 'applicant' : 'visitor'
}

/**
 * The club's own decline note, as the applicant reads it. Only a note the
 * club wrote (ai_feedback.source 'club') for the CURRENT status counts —
 * never an AI explanation or a stale note from an earlier status.
 */
export function clubNoteFromFeedback(aiFeedback: unknown, status: string | null | undefined): string | null {
  const note = clubNoteParts(aiFeedback, status)
  return note ? note.translation ?? note.original : null
}

/**
 * The club's own words, only when the note is being shown translated into the
 * reader's language (ai_feedback.translations, written by the server). Shown
 * below the translation so the reader can always see what the club wrote.
 */
export function clubNoteOriginalFromFeedback(aiFeedback: unknown, status: string | null | undefined): string | null {
  const note = clubNoteParts(aiFeedback, status)
  return note?.translation ? note.original : null
}

function clubNoteParts(aiFeedback: unknown, status: string | null | undefined): { original: string; translation: string | null } | null {
  if (status !== 'rejected' || !aiFeedback || typeof aiFeedback !== 'object' || Array.isArray(aiFeedback)) return null
  const fb = aiFeedback as Record<string, unknown>
  if (fb.source !== 'club' || fb.status !== 'rejected' || typeof fb.message !== 'string') return null
  const original = fb.message.trim()
  if (!original) return null
  const all = fb.translations && typeof fb.translations === 'object' && !Array.isArray(fb.translations)
    ? (fb.translations as Record<string, unknown>)
    : null
  const mine = all?.[intlLocale().slice(0, 2)]
  const translation = typeof mine === 'string' && mine.trim() && mine.trim() !== original ? mine.trim() : null
  return { original, translation }
}

/** "Applied 3 Sep 2026" — the full date on a closed role's application block (day first, like every date). */
export function appliedOnLine(appliedAt: string | null | undefined): string | null {
  const d = dayFirst(appliedAt, { year: 'always' })
  return d ? tOpportunities('dates.appliedOn', { date: d }) : null
}

export const APPLICATION_TONE_CLASS: Record<ApplicationTone, string> = {
  positive: 'bg-positive-soft text-positive',
  grey: 'bg-surface-grouped text-ink-2',
  neutral: 'bg-hockia-soft text-hockia-primary',
}

/** Status as words, no pill (List item / Application, Figma 551:647). */
export const APPLICATION_TONE_TEXT: Record<ApplicationTone, string> = {
  positive: 'text-positive',
  grey: 'text-ink-2',
  neutral: 'text-hockia-primary',
}

/** "Applied 2d" — same rule as the feed: never "ago". */
export function appliedLine(appliedAt: string | null, now = new Date()): string {
  if (!appliedAt) return ''
  const days = differenceInCalendarDays(now, new Date(appliedAt))
  if (days <= 0) return tOpportunities('dates.appliedToday')
  if (days < 7) return tOpportunities('dates.appliedDays', { days })
  if (days < 30) return tOpportunities('dates.appliedWeeks', { weeks: Math.round(days / 7) })
  return tOpportunities('dates.appliedOn', { date: dayFirst(appliedAt, { now }) })
}

/**
 * Application sent: the "Add a full match video" nudge only for a player who
 * has none yet (player_videos kind=full_match + player_full_game_videos
 * links). Unknown count (still loading / failed) → no nudge, so a player who
 * already has matches never sees it flash.
 */
export function showFullMatchNudge(role: string | null | undefined, fullMatchCount: number | null): boolean {
  return role === 'player' && fullMatchCount === 0
}

/** The Application sent tip (components/opportunities/ApplicationSent): about clubs in general, never about other applicants. */
export function fullMatchTip(): string {
  return tOpportunities('sent.fullMatchTip')
}
