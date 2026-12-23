/**
 * Opportunity freshness (migration 20261211100000, founder rulings of
 * 2026-12-11): the publisher is asked "Is this one still open?" when the
 * start date has passed or 60 days after posting; no answer in 7 days closes
 * it. The server owns the clock and the one-question-at-a-time rule; this
 * file reads the pending question, sends the answer and writes the copy.
 */
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { currentLanguage } from '@/i18n'
import { tClub } from '@/i18n/ns/club'
import { tOpportunities } from '@/i18n/ns/opportunities'

const DAY = 86_400_000

export type StillOpenReason = 'start_date' | 'age'

export interface StillOpenQuestion {
  opportunityId: string
  reason: StillOpenReason
  askedAt: string
}

/** The publisher's pending questions, oldest first. A failed read shows no card. */
export async function fetchStillOpenQuestions(publisherId: string): Promise<StillOpenQuestion[]> {
  try {
    const { data, error } = await supabase
      .from('opportunity_freshness_prompts')
      .select('opportunity_id, reason, asked_at')
      .eq('publisher_id', publisherId)
      .order('asked_at', { ascending: true })
    if (error) throw error
    return ((data ?? []) as { opportunity_id: string; reason: string; asked_at: string }[]).map((r) => ({
      opportunityId: r.opportunity_id,
      reason: r.reason === 'start_date' ? 'start_date' : 'age',
      askedAt: r.asked_at,
    }))
  } catch (err) {
    logger.debug('[opportunityFreshness] questions failed', err)
    return []
  }
}

/** "Still open": the server stamps the opportunity and drops the question. */
export async function confirmStillOpen(opportunityId: string): Promise<boolean> {
  const { error } = await supabase.rpc('confirm_opportunity_still_open', { p_opportunity_id: opportunityId })
  if (error) {
    logger.error('[opportunityFreshness] confirm failed', error)
    return false
  }
  return true
}

/** The one to show: the oldest question whose opportunity is in the open list. */
export function nextStillOpenQuestion<R extends { id: string; status?: string | null }>(questions: StillOpenQuestion[], open: R[]): { question: StillOpenQuestion; role: R } | null {
  for (const question of questions) {
    const role = open.find((r) => r.id === question.opportunityId && r.status === 'open')
    if (role) return { question, role }
  }
  return null
}

function monthName(isoDate: string): string {
  // A date-only value is read as a calendar day, never shifted by the time zone.
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`)
  const name = new Intl.DateTimeFormat(currentLanguage() === 'es' ? 'es' : 'en-GB', { month: 'long', timeZone: 'UTC' }).format(d)
  return currentLanguage() === 'es' ? name : name.charAt(0).toUpperCase() + name.slice(1)
}

/** The card's body: names the opportunity in full and says what happens with no answer. */
export function stillOpenBody(
  title: string,
  role: { start_date?: string | null; published_at?: string | null; created_at?: string | null },
  reason: StillOpenReason,
  now = new Date(),
): string {
  if (reason === 'start_date' && role.start_date) return tClub('stillOpen.bodyStartDate', { title, month: monthName(role.start_date) })
  const posted = role.published_at ?? role.created_at
  const days = posted ? Math.max(1, Math.floor((now.getTime() - new Date(posted).getTime()) / DAY)) : 60
  return tClub('stillOpen.bodyAge', { title, count: days })
}

/** Detail page: "Confirmed open by the club 3 days ago". Null until the publisher has answered. */
export function confirmedOpenLine(confirmedAt: string | null | undefined, now = new Date()): string | null {
  if (!confirmedAt) return null
  const at = new Date(confirmedAt).getTime()
  if (Number.isNaN(at)) return null
  const days = Math.max(0, Math.floor((now.getTime() - at) / DAY))
  return days < 1 ? tOpportunities('detail.confirmedOpenToday') : tOpportunities('detail.confirmedOpen', { count: days })
}
