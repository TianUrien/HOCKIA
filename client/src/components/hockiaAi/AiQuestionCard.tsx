import { ensureAiConsent } from '@/lib/aiConsent'
import { useEffect, useState } from 'react'
import { ArrowUp, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import type { AiQuestion } from '@/lib/aiQuestions'
import type { ReviseResult } from './ReviseBar'

/** 'unusable': the answer gave the asked field nothing; the question stays open. */
export type AnswerResult = ReviseResult | 'unusable'

/**
 * "Hockia AI asks, 1 of 2" (Create with Hockia AI, slice 7, exports 8 and 9):
 * takes the place of "Tell Hockia AI what to change" in the sticky bar while a
 * question is open. One-tap chips, an optional typed answer, always "Skip".
 */
export function AiQuestionCard({ question, index, total, onChip, onTyped, onSkip }: {
  question: AiQuestion
  index: number
  total: number
  onChip: (value: string) => void
  onTyped: (text: string) => Promise<AnswerResult>
  onSkip: () => void
}) {
  const t = useHockiaAiT()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<AnswerResult | null>(null)
  // The tapped chip shows as selected (soft violet) for a moment before the next question.
  const [picked, setPicked] = useState<string | null>(null)
  const pick = (value: string) => {
    if (picked) return
    setPicked(value)
    window.setTimeout(() => onChip(value), 300)
  }
  // A new question is announced and starts clean.
  useEffect(() => { setText(''); setFailed(null); setPicked(null) }, [question.key])
  const send = async () => {
    const answer = text.trim()
    if (answer.length < 1 || busy) return
    if (!(await ensureAiConsent())) return
    setBusy(true)
    setFailed(null)
    const res = await onTyped(answer).catch((): AnswerResult => 'failed')
    setBusy(false)
    if (res !== 'done') setFailed(res)
  }
  return (
    <section className="mb-2.5 rounded-[20px] bg-brand-soft px-4 pb-3 pt-2.5" aria-labelledby={`ai-q-${question.key}`} data-testid="ai-question" data-key={question.key}>
      <div className="flex items-center">
        <p className="flex-1 text-caption font-semibold text-brand-primary">{t('questions.asks', { n: index + 1, total })}</p>
        <button type="button" onClick={onSkip} disabled={busy} className="-my-2 -mr-2 flex min-h-11 items-center px-2 text-row font-semibold text-brand-primary disabled:opacity-50" data-testid="ai-question-skip">{t('questions.skip')}</button>
      </div>
      <p id={`ai-q-${question.key}`} role="status" aria-live="polite" className="text-body font-semibold text-ink-1">{question.text}</p>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby={`ai-q-${question.key}`}>
        {question.options.map((o) => (
          <button key={o.value} type="button" disabled={busy} aria-pressed={picked === o.value} onClick={() => pick(o.value)} className={cn('h-11 rounded-full px-4 text-row font-semibold disabled:opacity-50', picked === o.value ? 'bg-brand-primary/15 text-brand-primary ring-[1.5px] ring-inset ring-brand-primary' : 'bg-white text-ink-1 active:bg-surface-subtle')} data-testid={`ai-question-chip-${o.value}`}>{o.label}</button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send() }} className="mt-2 flex h-11 items-center gap-1 rounded-full bg-white pl-4 pr-0.5">
        <input
          value={text}
          onChange={(e) => { setText(e.target.value.slice(0, 200)); if (failed) setFailed(null) }}
          placeholder={t('questions.typePlaceholder')}
          aria-label={t('questions.typePlaceholder')}
          enterKeyHint="send"
          disabled={busy}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink-1 placeholder:text-ink-3 focus:outline-none"
          data-testid="ai-question-input"
        />
        <button type="submit" disabled={busy || !text.trim()} aria-label={t('revise.send')} className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-primary text-white disabled:opacity-40', "relative before:absolute before:-inset-0.5 before:content-['']")} data-testid="ai-question-send">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <ArrowUp className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />}
        </button>
      </form>
      {failed ? <p role="alert" className="px-2 pt-1.5 text-caption text-status-danger">{failed === 'limit' ? t('revise.limit') : failed === 'unusable' ? t('questions.unusable') : t('revise.failed')}</p> : null}
    </section>
  )
}
