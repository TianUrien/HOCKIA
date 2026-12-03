import { useEffect, useRef, useState } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import { currentLanguage } from '@/i18n'
import { hapticSelection } from '@/lib/haptics'
import { cn } from '@/lib/utils'
import { trackDbEvent } from '@/lib/trackDbEvent'
import {
  AI_FEEDBACK_COMMENT_MAX,
  AI_FEEDBACK_REASONS,
  aiFeedbackGiven,
  clearAiFeedback,
  saveAiFeedback,
  type AiFeedbackGiven,
  type AiFeedbackRating,
  type AiFeedbackReason,
} from '@/lib/hockiaAiFeedback'

type Saved = AiFeedbackGiven
const given = aiFeedbackGiven

interface AnswerFeedbackProps {
  userId: string
  messageId: string
  /** The member's question that this answer replied to, as they read it. */
  question: string | null
  answer: string
  kind?: string | null
}

/**
 * Thumbs up / down under one Hockia AI answer. A thumbs down is saved at once
 * and then offers a reason and an optional note, so the signal is kept even
 * when the member stops there.
 */
export function AnswerFeedback({ userId, messageId, question, answer, kind }: AnswerFeedbackProps) {
  const t = useHockiaAiT()
  const [saved, setSaved] = useState<Saved | null>(() => given.get(messageId) ?? null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reason, setReason] = useState<AiFeedbackReason | null>(null)
  const [comment, setComment] = useState('')

  const remember = (next: Saved | null) => {
    if (next) given.set(messageId, next)
    else given.delete(messageId)
    setSaved(next)
  }

  const base = { userId, messageId, question, answer, kind, language: currentLanguage() }

  const rate = async (rating: AiFeedbackRating) => {
    if (busy) return
    void hapticSelection()
    setBusy(true)
    setFailed(false)
    const previous = saved
    if (previous?.rating === rating) {
      remember(null)
      const ok = await clearAiFeedback(userId, messageId)
      if (!ok) { remember(previous); setFailed(true) }
    } else {
      remember({ rating, detailSent: false })
      setReason(null)
      setComment('')
      const ok = await saveAiFeedback({ ...base, rating })
      if (ok) trackDbEvent('hockia_ai_answer_rated', undefined, undefined, { rating })
      else { remember(previous); setFailed(true) }
    }
    setBusy(false)
  }

  const sendDetail = async () => {
    if (busy || !reason) return
    setBusy(true)
    setFailed(false)
    const ok = await saveAiFeedback({ ...base, rating: 'down', reason, comment })
    if (ok) remember({ rating: 'down', detailSent: true })
    else setFailed(true)
    setBusy(false)
  }

  const thumb = (rating: AiFeedbackRating) => {
    const Icon = rating === 'up' ? ThumbsUp : ThumbsDown
    const selected = saved?.rating === rating
    const label = t(rating === 'up' ? 'answerFeedback.helpful' : 'answerFeedback.notHelpful')
    return (
      <button
        type="button"
        onClick={() => void rate(rating)}
        aria-pressed={selected}
        aria-label={label}
        title={label}
        className="group flex h-11 w-11 items-center justify-center"
        data-testid={`hockia-ai-feedback-${rating}`}
      >
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-full transition-colors', selected ? 'bg-brand-soft text-brand-primary' : 'text-ink-3 group-hover:bg-surface-muted group-active:bg-surface-muted')}>
          <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        </span>
      </button>
    )
  }

  const askDetail = saved?.rating === 'down' && !saved.detailSent
  const detailRef = useRef<HTMLDivElement>(null)
  // The reason panel opens under the last answer, behind the composer: bring it into view.
  useEffect(() => {
    if (askDetail) detailRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [askDetail])
  const thanks = saved && (saved.rating === 'up' || saved.detailSent)

  return (
    <div className="mt-1" data-testid="hockia-ai-feedback">
      <div className="-ml-2.5 flex items-center" role="group" aria-label={t('answerFeedback.rateLabel')}>
        {thumb('up')}
        {thumb('down')}
        {thanks && !failed && <span className="ml-1 text-[13px] leading-[18px] text-ink-3" role="status" data-testid="hockia-ai-feedback-thanks">{t('answerFeedback.thanks')}</span>}
        {failed && <span className="ml-1 text-[13px] leading-[18px] text-status-danger" role="alert" data-testid="hockia-ai-feedback-failed">{t('answerFeedback.failed')}</span>}
      </div>

      {askDetail && (
        <div ref={detailRef} className="mt-1 scroll-mb-3 rounded-[16px] border border-line bg-white p-3" data-testid="hockia-ai-feedback-detail">
          <p className="text-[14px] font-semibold leading-5 text-ink-1">{t('answerFeedback.whatWasOff')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {AI_FEEDBACK_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => { void hapticSelection(); setReason(r) }}
                aria-pressed={reason === r}
                className={cn('min-h-[36px] rounded-full border px-3 text-[14px] leading-5 transition-colors', reason === r ? 'border-transparent bg-brand-soft font-semibold text-brand-primary' : 'border-line bg-white text-ink-1')}
                data-testid="hockia-ai-feedback-reason"
                data-reason={r}
              >
                {t(`answerFeedback.reasons.${r}`)}
              </button>
            ))}
          </div>
          <label className="mt-2.5 block">
            <span className="sr-only">{t('answerFeedback.commentPlaceholder')}</span>
            <textarea
              value={comment}
              rows={2}
              maxLength={AI_FEEDBACK_COMMENT_MAX}
              onChange={(e) => setComment(e.target.value)}
              placeholder={t('answerFeedback.commentPlaceholder')}
              className="block w-full resize-none rounded-[12px] border border-line bg-white px-3 py-2 text-[16px] leading-[22px] text-ink-1 placeholder:text-ink-3 focus:border-brand-primary focus:outline-none"
              data-testid="hockia-ai-feedback-comment"
            />
          </label>
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={() => void sendDetail()}
              disabled={!reason || busy}
              className="min-h-[36px] rounded-full bg-brand-soft px-4 text-[14px] font-semibold leading-5 text-brand-primary disabled:opacity-50"
              data-testid="hockia-ai-feedback-send"
            >
              {t('answerFeedback.send')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
