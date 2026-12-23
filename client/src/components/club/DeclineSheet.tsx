import { AiConsentButton } from '@/components/hockiaAi/AiConsentButton'
import { useAiConsent } from '@/hooks/useAiConsent'
import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { DECLINE_REASON_CHIPS } from '@/lib/clubRecruiting'
import { cn } from '@/lib/utils'
import { currentLanguage } from '@/i18n'
import { useRecruitingT } from '@/i18n/ns/recruiting'

/**
 * Decline sheet (Figma 04 Club · Decline 326:528; DEV NOTE 327:576). The
 * club picks one of the nine reason codes; Hockia AI drafts a kind note in
 * the club's voice (application-feedback, mode 'draft'), regenerated when
 * the reason changes until the club edits it. "Decline and send" hands
 * the reason + the note (as written) back to the review screen, which holds
 * the decision for the Undo window before it is sent.
 */
interface DeclineSheetProps {
  open: boolean
  applicationId: string
  firstName: string
  /** False when the profile has no name and firstName is a generic fallback. */
  hasName?: boolean
  onCancel: () => void
  onSend: (reason: string, message: string) => void
  /** Reason picked when the sheet opens (the email deep link, ?decline=1), so
   *  Hockia AI drafts the note at once. The club can still change it. */
  initialReason?: string | null
}

const MAX = 600

export function DeclineSheet({ open, applicationId, firstName, hasName = true, onCancel, onSend, initialReason = null }: DeclineSheetProps) {
  const t = useRecruitingT()
  const [reason, setReason] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [edited, setEdited] = useState(false)
  // The last text Hockia AI drafted: the sparkle shows only while the note IS
  // that draft, untouched (round 5) — once the club rewrites it, it's theirs.
  const [aiDraft, setAiDraft] = useState<string | null>(null)
  const [drafting, setDrafting] = useState(false)
  const reqRef = useRef(0)
  // Without permission nothing is drafted: the field is empty and ready, with a button to ask (fault 71).
  const aiAllowed = useAiConsent()

  useEffect(() => {
    if (!open) { setReason(null); setNote(''); setEdited(false); setAiDraft(null) }
    else if (initialReason && DECLINE_REASON_CHIPS.some((r) => r.code === initialReason)) setReason((r) => r ?? initialReason)
  }, [open, initialReason])

  useEffect(() => {
    if (!open || !reason || edited || !aiAllowed) return
    const req = ++reqRef.current
    setDrafting(true)
    void (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('application-feedback', { body: { mode: 'draft', application_id: applicationId, reason, locale: currentLanguage() } })
        if (req !== reqRef.current) return
        if (error) throw error
        const msg = (data as { message?: string } | null)?.message ?? ''
        setNote(msg)
        setAiDraft(msg || null)
      } catch (err) {
        logger.warn('[DeclineSheet] draft failed', err)
      } finally {
        if (req === reqRef.current) setDrafting(false)
      }
    })()
  }, [open, reason, edited, applicationId, aiAllowed])

  const showsAiDraft = drafting || (aiDraft !== null && note === aiDraft)
  const canSend = Boolean(reason) && note.trim().length > 0 && note.length <= MAX && !drafting

  return (
    <BottomSheet open={open} onClose={onCancel} ariaLabel={t('declineSheet.ariaLabel', { name: firstName })}>
      <div className="flex flex-col gap-3.5 px-5 pb-6 pt-1" data-testid="decline-sheet">
        <div className="pt-1">
          <h2 className="text-[22px] font-bold leading-7 tracking-[-0.11px] text-ink-1">{t('declineSheet.title', { name: firstName })}</h2>
          <p className="mt-1 text-[14px] leading-5 text-ink-2">{hasName ? t('declineSheet.intro', { name: firstName }) : t('declineSheet.introNoName')}</p>
        </div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('declineSheet.reasonLabel')}>
          {DECLINE_REASON_CHIPS.map((r) => (
            <button
              key={r.code}
              type="button"
              role="radio"
              aria-checked={reason === r.code}
              onClick={() => { setReason(r.code); if (!edited) setNote('') }}
              className={cn('rounded-full px-3.5 py-2 text-[14px] font-semibold', reason === r.code ? 'bg-brand-soft text-brand-primary' : 'bg-surface-grouped text-ink-1')}
            >
              {r.label}
            </button>
          ))}
        </div>
        {reason && (
          <div className="flex flex-col gap-2 rounded-card bg-surface-grouped p-3.5 focus-within:ring-2 focus-within:ring-focus-ring">
            {showsAiDraft ? (
              <span className="flex items-center gap-1.5 text-caption font-semibold text-hockia-primary" data-testid="decline-note-ai">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={2} /> {drafting ? t('declineSheet.drafting') : t('declineSheet.drafted')}
              </span>
            ) : (
              <span className="text-caption font-semibold text-ink-2" data-testid="decline-note-own">{t('declineSheet.ownNote')}</span>
            )}
            {!aiAllowed && !edited && <AiConsentButton kind="write" onAllowed={() => {}} testId="decline-ai-consent" />}
            <textarea
              value={note}
              onChange={(e) => { setNote(e.target.value); setEdited(true) }}
              rows={Math.max(4, Math.ceil(note.length / 40))}
              maxLength={MAX}
              aria-label={t('declineSheet.noteLabel', { name: firstName })}
              placeholder={drafting ? '' : t('declineSheet.notePlaceholder', { name: firstName })}
              className="w-full resize-none bg-transparent text-[15px] leading-[21px] text-ink-1 outline-none focus-visible:outline-none placeholder:text-ink-3"
            />
          </div>
        )}
        <p className="text-caption text-ink-3">{t('declineSheet.footer')}</p>
        <button
          type="button"
          disabled={!canSend}
          onClick={() => reason && onSend(reason, note.trim())}
          className="flex h-12 w-full items-center justify-center rounded-full bg-status-danger text-body font-semibold text-white active:bg-status-danger-strong disabled:opacity-40"
        >
          {t('declineSheet.send')}
        </button>
        <button type="button" onClick={onCancel} className="flex min-h-11 w-full items-center justify-center text-body font-semibold text-hockia-primary">{t('declineSheet.cancel')}</button>
      </div>
    </BottomSheet>
  )
}
