/**
 * applicationOutcomes — groups application_status values into the buckets the
 * admin Opportunities chart shows (Fit, Maybe, Not a fit, No reply, …).
 *
 * The words follow the club's own triage words ("Top pick", "Maybe",
 * "Not a fit") so admins and clubs talk about the same thing. Every enum value
 * lands in exactly one bucket; an unknown value (a future enum addition) goes
 * to "Other" instead of disappearing from the total.
 */
import type { ApplicationStatusCount } from '../types'

export type OutcomeKey =
  | 'fit'
  | 'offer'
  | 'maybe'
  | 'not_fit'
  | 'pending'
  | 'no_response'
  | 'withdrawn'
  | 'filled'
  | 'other'

export interface OutcomeBucket {
  key: OutcomeKey
  label: string
  color: string
  count: number
}

const BUCKETS: { key: OutcomeKey; label: string; color: string; statuses: string[] }[] = [
  { key: 'fit', label: 'Fit (top pick)', color: '#10b981', statuses: ['shortlisted'] },
  { key: 'offer', label: 'Offer or signed', color: '#047857', statuses: ['offered', 'accepted', 'signed_pending_confirmation', 'signed', 'offer_declined'] },
  { key: 'maybe', label: 'Maybe', color: '#0ea5e9', statuses: ['maybe'] },
  { key: 'not_fit', label: 'Not a fit', color: '#64748b', statuses: ['rejected'] },
  { key: 'pending', label: 'Waiting for the club', color: '#6C2BD9', statuses: ['pending'] },
  { key: 'no_response', label: 'No reply (expired)', color: '#f59e0b', statuses: ['no_response'] },
  { key: 'withdrawn', label: 'Withdrawn by applicant', color: '#cbd5e1', statuses: ['withdrawn'] },
  { key: 'filled', label: 'Role filled', color: '#6366f1', statuses: ['filled'] },
]

const OTHER = { key: 'other' as const, label: 'Other', color: '#94a3b8' }

/** One bucket per outcome, in a fixed order, zeros kept so the legend is stable. */
export function groupOutcomes(rows: readonly ApplicationStatusCount[]): OutcomeBucket[] {
  const out: OutcomeBucket[] = BUCKETS.map((b) => ({ key: b.key, label: b.label, color: b.color, count: 0 }))
  let other = 0
  for (const r of rows) {
    const i = BUCKETS.findIndex((b) => b.statuses.includes(r.status))
    if (i === -1) other += r.count
    else out[i].count += r.count
  }
  if (other > 0) out.push({ ...OTHER, count: other })
  return out
}

export interface OutcomeSummary {
  total: number
  /** Applications the club answered: fit, offer, maybe or not a fit. */
  replied: number
  /** Applications that expired with no club reply. */
  expired: number
  /** Still waiting for the club. */
  waiting: number
}

export function summarizeOutcomes(buckets: readonly OutcomeBucket[]): OutcomeSummary {
  const n = (k: OutcomeKey) => buckets.find((b) => b.key === k)?.count ?? 0
  return {
    total: buckets.reduce((s, b) => s + b.count, 0),
    replied: n('fit') + n('offer') + n('maybe') + n('not_fit'),
    expired: n('no_response'),
    waiting: n('pending'),
  }
}
