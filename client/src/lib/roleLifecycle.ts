/**
 * Close / reopen a role — the one mapping shared by the desktop close dialog
 * (OpportunitiesTab) and the phone role menu (Club v2).
 *
 * Close writes status 'closed' + closed_reason. "Filled" and "Not filled / no
 * longer needed" map to the existing closed_reason values 'filled' and
 * 'withdrawn'. filled_via_hockia is server-controlled ("Filled through
 * Hockia" comes only from a signing the player confirmed), so a close never
 * sends it.
 */
import { tOpportunities } from '@/i18n/ns/opportunities'

export type RoleCloseOutcome = 'filled' | 'withdrawn'

export interface RoleClosePatch {
  status: 'closed'
  closed_reason: RoleCloseOutcome
}

export function closeRolePatch(outcome: RoleCloseOutcome): RoleClosePatch {
  return { status: 'closed', closed_reason: outcome }
}

export interface RoleReopenPatch {
  status: 'open'
  closed_reason: null
  filled_via_hockia: null
  auto_closed_at: null
  closed_at: null
  application_deadline?: string
}

/**
 * Reopen restores publisher intent: clears the close fields and the hygiene
 * auto-close marker (a still-valid renewal-email token must not reopen a role
 * the club later closed), and when the deadline has already passed extends it
 * 30 days (mirrors apply_renewal_action) so the daily sweep doesn't re-close
 * it the next morning. Clearing filled_via_hockia is allowed by the server
 * guard; only setting it to true is refused.
 */
export function reopenRolePatch(applicationDeadline: string | null | undefined, now = new Date()): RoleReopenPatch {
  const patch: RoleReopenPatch = {
    status: 'open',
    closed_reason: null,
    filled_via_hockia: null,
    auto_closed_at: null,
    closed_at: null,
  }
  const today = now.toISOString().slice(0, 10)
  if (applicationDeadline && applicationDeadline.slice(0, 10) < today) {
    const extended = new Date(now)
    extended.setUTCDate(extended.getUTCDate() + 30)
    patch.application_deadline = extended.toISOString().slice(0, 10)
  }
  return patch
}

/** Applications still waiting on the club — the ones a close-as-filled moves to
 *  "Role filled" and notifies (public._fill_waiting_applications). */
export const WAITING_APPLICATION_STATUSES = ['pending', 'shortlisted', 'maybe', 'offered', 'accepted'] as const

/** Toast after a close — phone sheet and desktop tab share it. A club closing
 *  as filled hasn't necessarily signed through Hockia, so no congratulations:
 *  just what happened, and that applicants were told ONLY when some were still
 *  waiting (founder copy 2026-09-26; round 5: never claim it with 0). */
export function closeRoleToast(outcome: RoleCloseOutcome, waitingApplicants = 0): string {
  if (outcome !== 'filled') return tOpportunities('roleLifecycle.closed')
  return waitingApplicants > 0 ? tOpportunities('roleLifecycle.closedFilledTold') : tOpportunities('roleLifecycle.closedFilled')
}

/** Toast after a close that told the waiting players (Club speed CS6). */
export function closeRoleToldToast(told: number, failed: number): string {
  if (told === 0 && failed > 0) return tOpportunities('roleLifecycle.closedNoneTold', { count: failed })
  return failed > 0 ? tOpportunities('roleLifecycle.closedSomeTold', { count: told, failed }) : tOpportunities('roleLifecycle.closedAllTold', { count: told })
}

/**
 * An admin took this role down (migration 20261223230000): the database
 * refuses the reopen with the hint `opportunity_taken_down`.
 */
export function isRoleTakenDownError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { hint?: unknown; message?: unknown }
  return e.hint === 'opportunity_taken_down'
    || (typeof e.message === 'string' && e.message.includes('removed by Hockia'))
}

/** What the publisher reads when they try to reopen a role that was taken down. */
export function roleTakenDownMessage(): string {
  return tOpportunities('roleLifecycle.reopenTakenDown')
}

/** Reopen toast — phone and desktop share it. */
export function reopenRoleToast(): string {
  return tOpportunities('roleLifecycle.reopened')
}

/** The "not filled" close choice — phone and desktop share it. */
export function closeNotFilledLabel(): string {
  return tOpportunities('roleLifecycle.closeNotFilled')
}

/** Applications that make a role undeletable: a confirmed signing (signed) or one
 *  waiting for the player to confirm. Same list as the BEFORE DELETE trigger
 *  on opportunities (20261009200000_club_flow_fixes.sql). */
export const SIGNING_LOCK_STATUSES = ['signed', 'signed_pending_confirmation'] as const

/** Founder copy 2026-10-09: why "Delete permanently" is off for such a role. */
export function roleHasSigningMessage(): string {
  return tOpportunities('roleLifecycle.hasSigning')
}

/** True when a delete was refused by the server because the role has a signing
 *  (P0001 from guard_opportunity_delete_with_signing). */
export function isRoleHasSigningError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const msg = String((err as { message?: unknown }).message ?? '')
  return /has a confirmed signing, so it can['’]t be deleted/.test(msg)
}

/**
 * Application deadline rule (founder ruling 11 Oct 2026; enforced in the
 * database by 20261011160000): an open role's deadline is between today and
 * two years ahead. `min` / `max` feed the date picker; `deadlineError` the
 * inline message. Dates are YYYY-MM-DD, local calendar day.
 */
export function deadlineBounds(now = new Date()): { min: string; max: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const max = new Date(now)
  max.setFullYear(max.getFullYear() + 2)
  return { min: day(now), max: day(max) }
}

export function deadlineError(value: string | null | undefined, now = new Date()): string | null {
  if (!value) return null
  const { min, max } = deadlineBounds(now)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return tOpportunities('roleLifecycle.deadlineInvalid')
  if (value < min) return tOpportunities('roleLifecycle.deadlinePast')
  if (value > max) return tOpportunities('roleLifecycle.deadlineTooFar')
  return null
}
