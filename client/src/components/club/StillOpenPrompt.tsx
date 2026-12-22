import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useToastStore } from '@/lib/toast'
import { midSentence } from '@/lib/midSentence'
import { genderPill, roleTitle } from '@/lib/opportunityCopy'
import { shortDayOf } from '@/lib/signing'
import { cn } from '@/lib/utils'
import { useClubT } from '@/i18n/ns/club'
import { useKeptState } from '@/hooks/useKeptState'
import { confirmStillOpen, fetchStillOpenQuestions, nextStillOpenQuestion, stillOpenBody, type StillOpenQuestion } from '@/lib/opportunityFreshness'
import { CloseRoleSheet } from './CloseRoleSheet'

/**
 * "Is this one still open?" (Opportunities redesign, founder rulings of
 * 2026-12-11; Figma export 44). The publisher is asked when the start date
 * has passed or 60 days after posting; no answer in 7 days closes the
 * opportunity. One card at a time, oldest first. Amber because the publisher
 * must act. The body names the opportunity in full and wraps; the two buttons
 * stay side by side. A row under the body tells same-titled opportunities
 * apart (team, city, posted day) and opens the opportunity. "Still open" answers and removes the card; "Close it"
 * opens the usual close confirmation.
 */
export interface StillOpenRole {
  id: string
  club_id: string
  title: string
  status?: string | null
  position?: string | null
  opportunity_type?: string | null
  start_date?: string | null
  gender?: string | null
  location_city?: string | null
  published_at?: string | null
  created_at?: string | null
}

interface Props {
  recruiterId: string | null | undefined
  /** The recruiter's open list (drafts included; only open ones are asked about). */
  open: StillOpenRole[]
  /** After an answer or a close landed, so the host reloads its list. */
  onChanged: () => void
  /** Another prompt is showing above the list (Addendum 6): this one waits, nothing is lost. */
  held?: boolean
  /** Tells the host whether a question is on screen, so the next prompt waits its turn. */
  onShowing?: (showing: boolean) => void
  className?: string
}

export function StillOpenPrompt({ recruiterId, open, onChanged, held = false, onShowing, className }: Props) {
  const t = useClubT()
  const addToast = useToastStore((s) => s.addToast)
  const navigate = useNavigate()
  const [questions, setQuestions] = useKeptState<StillOpenQuestion[]>(`stillOpen:${recruiterId}`, [])
  const [busy, setBusy] = useState(false)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (!recruiterId) return
    let cancelled = false
    void fetchStillOpenQuestions(recruiterId).then((rows) => { if (!cancelled) setQuestions(rows) })
    return () => { cancelled = true }
  }, [recruiterId, setQuestions])

  const next = useMemo(() => nextStillOpenQuestion(questions, open), [questions, open])
  const showing = Boolean(next && recruiterId && !held)
  // Before the frame is painted, so the next prompt never shows under this one (fault 66).
  useLayoutEffect(() => { onShowing?.(showing) }, [showing, onShowing])
  if (!next || !recruiterId || held) return null
  const { question, role } = next
  const title = roleTitle({ position: role.position ?? null, title: role.title, opportunity_type: role.opportunity_type ?? null })
  // The date never breaks across lines ("31 / may"): its spaces are non-breaking.
  const postedOn = shortDayOf(role.published_at ?? role.created_at)
  const which = [genderPill(role.gender)?.label ?? null, role.location_city?.trim() || null, postedOn ? t('clubRoles.posted', { date: postedOn.replace(/ /g, '\u00a0') }) : null].filter((x): x is string => Boolean(x)).map((x, i, all) => (i > 0 && postedOn && i === all.length - 1 ? midSentence(x) : x)).join(', ')
  const answered = () => setQuestions((rows) => rows.filter((q) => q.opportunityId !== question.opportunityId))

  const stillOpen = async () => {
    if (busy) return
    setBusy(true)
    const ok = await confirmStillOpen(role.id)
    setBusy(false)
    if (!ok) { addToast(t('stillOpen.failed'), 'error'); return }
    answered()
    addToast(t('stillOpen.confirmed'), 'success')
    onChanged()
  }

  return (
    <>
      <section className={cn('flex flex-col gap-3 rounded-[20px] bg-status-warning-soft p-4', className)} aria-labelledby="still-open-title" data-testid="still-open-prompt">
        <div>
          <h2 id="still-open-title" className="text-[17px] font-semibold leading-[22px] text-ink-1">{t('stillOpen.title')}</h2>
          <p className="mt-1 break-words text-secondary text-ink-1" data-testid="still-open-body">{stillOpenBody(title, role, question.reason)}</p>
          {which && (
            <button type="button" onClick={() => navigate(`/opportunities/${role.id}`)} className="-mx-1 mt-1 flex min-h-[44px] w-[calc(100%+8px)] items-center gap-1 rounded-[12px] px-1 text-left text-secondary font-semibold text-ink-1 active:bg-black/5" data-testid="still-open-which">
              <span className="min-w-0 flex-1 break-words">{which}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-2" strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="flex gap-2.5">
          <button type="button" disabled={busy} onClick={() => void stillOpen()} className="flex h-12 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-full bg-hockia-soft px-3 text-[16px] font-semibold text-brand-text active:bg-brand-soft-pressed disabled:opacity-50" data-testid="still-open-confirm">
            {t('stillOpen.stillOpen')}
          </button>
          <button type="button" disabled={busy} onClick={() => setClosing(true)} className="flex h-12 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-full border border-line bg-white px-3 text-[16px] font-semibold text-ink-1 disabled:opacity-50" data-testid="still-open-close">
            {t('stillOpen.closeIt')}
          </button>
        </div>
      </section>
      <CloseRoleSheet
        open={closing}
        role={role}
        onCancel={() => setClosing(false)}
        onClosed={() => { setClosing(false); answered(); onChanged() }}
      />
    </>
  )
}
