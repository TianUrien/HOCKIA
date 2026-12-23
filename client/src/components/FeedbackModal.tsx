/**
 * FeedbackModal — in-app feedback collection.
 *
 * The shared BottomSheet (bottom sheet on phones, centred on desktop). Five-
 * category intent radio + free-text body + optional urgent flag.
 * Auto-captures route/role/device via useFeedback (which calls the
 * submit_user_feedback RPC).
 *
 * The X, the scrim, a drag down and Escape close it, never while it is sending.
 * None of them loses what the member wrote.
 */

import { HockiaHelpLine } from '@/components/HockiaHelpLine'
import { useEffect } from 'react'
import { X, Bug, HelpCircle, Sparkles, Heart, MessageSquare, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useFeedback, type FeedbackCategory } from '@/hooks/useFeedback'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { fieldArea, fieldLabel } from '@/components/ui/fieldClasses'
import { useFeedbackDraft } from '@/lib/feedbackDraft'
import { cn } from '@/lib/utils'
import { Trans } from 'react-i18next'
import { useSettingsT } from '@/i18n/ns/settings'

interface FeedbackModalProps {
  open: boolean
  onClose: () => void
}

/** Label and description: settings catalog, `feedbackModal.categories.<id>.label` / `.description`. */
const CATEGORIES: Array<{
  id: FeedbackCategory
  icon: typeof Bug
}> = [
  { id: 'bug',       icon: Bug },
  { id: 'confusing', icon: HelpCircle },
  { id: 'idea',      icon: Sparkles },
  { id: 'praise',    icon: Heart },
  { id: 'other',     icon: MessageSquare },
]

const MIN_BODY_LENGTH = 50
const MAX_BODY_LENGTH = 2000

export default function FeedbackModal({ open, onClose }: FeedbackModalProps) {
  const t = useSettingsT()
  const { status, submitFeedback, reset } = useFeedback()
  const { category, body, isUrgent } = useFeedbackDraft()

  // Re-opens start without the last result. What the member wrote stays
  // (feedbackDraft.ts).
  useEffect(() => {
    if (open) return
    // Defer the reset to avoid a flash of "idle" state during the
    // close animation.
    const id = window.setTimeout(() => {
      reset()
    }, 150)
    return () => window.clearTimeout(id)
  }, [open, reset])

  const canSubmit =
    category !== null &&
    body.trim().length >= MIN_BODY_LENGTH &&
    body.length <= MAX_BODY_LENGTH &&
    status.kind !== 'submitting'

  const handleSubmit = () => {
    if (!canSubmit || category === null) return
    void submitFeedback({ category, body: body.trim(), isUrgent })
  }

  const handleClose = () => {
    if (status.kind === 'submitting') return // don't close mid-submit
    onClose()
  }

  return (
    <BottomSheet open={open} onClose={handleClose} ariaLabel={t('feedbackModal.title')} initialFocus="panel">
      <div data-testid="feedback-modal">
        <div data-sheet-header="" className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white pb-1 pl-5 pr-2.5 pt-1">
          <h2 className="text-[22px] font-bold leading-7 tracking-[-0.11px] text-ink-1">{t('feedbackModal.title')}</h2>
          <IconButton label={t('feedbackModal.close')} onClick={handleClose} disabled={status.kind === 'submitting'}>
            <X className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        </div>

        {status.kind === 'success' ? (
          <div className="px-5 pb-4 pt-6 text-center">
            <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-positive-soft">
              <CheckCircle2 className="h-7 w-7 text-positive" aria-hidden="true" />
            </div>
            <h3 className="text-[17px] font-semibold leading-[22px] text-ink-1">{t('feedbackModal.successTitle')}</h3>
            <p className="mt-1 text-row text-ink-2">{t('feedbackModal.successBody')}</p>
            <Button block className="mt-6" onClick={handleClose}>{t('feedbackModal.done')}</Button>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-5 px-5 pb-4">
              <div>
                <p className="text-row text-ink-2">{t('feedbackModal.subtitle')}</p>
                <HockiaHelpLine moment="feedback_form" />
              </div>

              <div>
                <p className={fieldLabel}>{t('feedbackModal.categoryQuestion')}</p>
                <div className="flex flex-col gap-2">
                  {CATEGORIES.map((cat) => {
                    const Icon = cat.icon
                    const selected = category === cat.id
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => useFeedbackDraft.setState({ category: cat.id })}
                        aria-pressed={selected}
                        className={cn('flex min-h-[44px] w-full items-center gap-3 rounded-[16px] px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary', selected ? 'bg-brand-soft ring-[1.5px] ring-inset ring-brand-primary' : 'bg-surface-subtle active:bg-surface-muted-pressed')}
                        data-testid={`feedback-category-${cat.id}`}
                      >
                        <Icon className="h-5 w-5 shrink-0 text-ink-2" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[16px] font-semibold leading-[21px] text-ink-1">{t(`feedbackModal.categories.${cat.id}.label`)}</span>
                          <span className="block text-secondary text-ink-2">{t(`feedbackModal.categories.${cat.id}.description`)}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="feedback-body" className={fieldLabel}>{t('feedbackModal.bodyLabel')}</label>
                <textarea
                  id="feedback-body"
                  value={body}
                  onChange={(e) => useFeedbackDraft.setState({ body: e.target.value.slice(0, MAX_BODY_LENGTH) })}
                  rows={5}
                  placeholder={t('feedbackModal.bodyPlaceholder')}
                  className={fieldArea}
                  data-testid="feedback-body"
                />
                <p className={cn('mt-1.5 text-caption', body.length < MIN_BODY_LENGTH ? 'text-ink-3' : 'text-positive')}>
                  {body.length < MIN_BODY_LENGTH
                    ? t('feedbackModal.charsNeeded', { count: MIN_BODY_LENGTH - body.length })
                    : t('feedbackModal.charCount', { length: body.length, max: MAX_BODY_LENGTH })}
                </p>
              </div>

              <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={isUrgent}
                  onChange={(e) => useFeedbackDraft.setState({ isUrgent: e.target.checked })}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-brand-primary"
                />
                <span>
                  <span className="block text-row font-semibold text-ink-1">{t('feedbackModal.urgentLabel')}</span>
                  <span className="block text-secondary text-ink-2">{t('feedbackModal.urgentHint')}</span>
                </span>
              </label>

              <p className="rounded-[16px] bg-surface-subtle px-4 py-3 text-caption text-ink-2">
                <Trans t={t} i18nKey="feedbackModal.disclosure" components={{ strong: <strong /> }} />
              </p>

              {status.kind === 'error' && (
                <div className="flex items-start gap-2 rounded-[16px] bg-status-danger-soft px-4 py-3" role="alert">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-danger" aria-hidden="true" />
                  <p className="text-secondary text-status-danger-strong">{status.message}</p>
                </div>
              )}
            </div>

            <div data-sheet-footer="" className="sticky bottom-0 bg-white px-5 pb-1 pt-3 border-t border-line">
              <Button block onClick={handleSubmit} disabled={!canSubmit} loading={status.kind === 'submitting'}>{t('feedbackModal.send')}</Button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
