import { useEffect, useRef } from 'react'
import { Loader2, Sparkles, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useClubT } from '@/i18n/ns/club'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'

/** "Use my own text", and "Use Hockia AI's text" to go back: only the description changes. */
export function OwnTextLink({ shown, onSwitch, className }: { shown: 'mine' | 'ai'; onSwitch: () => void; className?: string }) {
  const t = useClubT()
  return (
    <button type="button" onClick={onSwitch} className={cn('flex min-h-11 items-center gap-1.5 text-left text-secondary font-semibold text-hockia-primary', className)} data-testid="post-role-own-text">
      <Undo2 className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
      {shown === 'ai' ? t('postRole.ai.useMine') : t('postRole.ai.useAi')}
    </button>
  )
}

/** What the last "Improve my text" left to say. `null`: nothing. */
export type ImproveNote = 'done' | 'same' | 'failed' | 'limit' | null

/**
 * Under "About the opportunity": the Hockia AI button, the way back to the
 * other text, and one line that says where things stand (design 2026-12-30).
 * The line is under the buttons, never a toast over Publish, and is always
 * mounted so a screen reader hears it change. Only a failure is red.
 */
export function AboutAiControls({ hasText, working, note, own, onRun, onStop, sparkle = false, className, testId }: {
  /** With text in the box Hockia AI improves it; with an empty box it drafts from the fields. */
  hasText: boolean
  working: boolean
  note: ImproveNote
  /** The other text, when there is one to switch to. */
  own: { shown: 'mine' | 'ai'; onSwitch: () => void } | null
  onRun: () => void
  onStop: () => void
  sparkle?: boolean
  className?: string
  testId?: string
}) {
  const t = useClubT()
  const line = working
    ? (hasText ? t('postRole.ai.wait') : null)
    : note === 'done' ? t('postRole.ai.done')
      : note === 'same' ? t('postRole.ai.same')
        : note === 'failed' ? t('postRole.ai.failed')
          : note === 'limit' ? t('postRole.ai.improveLimit')
            : null
  // A new line can land under the bottom bar (360 with large text): bring it into view.
  const lineRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (line) lineRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [line])
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-x-5">
        {working ? (
          <>
            <span className="flex min-h-11 items-center gap-1.5 text-secondary font-semibold text-ink-3" data-testid={testId}>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
              {hasText ? t('postRole.ai.improving') : t('postRole.ai.drafting')}
            </span>
            <button type="button" onClick={onStop} className="flex min-h-11 items-center text-secondary font-semibold text-hockia-primary" data-testid="post-role-ai-stop">
              {t('postRole.ai.stop')}
            </button>
          </>
        ) : (
          <>
            {/* Today's changes are used up: no button to press in vain. An empty box still drafts (its own limit). */}
            {!(hasText && note === 'limit') && (
              <button type="button" onClick={onRun} className="flex min-h-11 items-center gap-1.5 text-left text-secondary font-semibold text-hockia-primary" data-testid={testId}>
                {sparkle && <Sparkles className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />}
                {!hasText ? t('postRole.ai.draft') : note === 'failed' ? t('postRole.ai.retry') : t('postRole.ai.improve')}
              </button>
            )}
            {own && <OwnTextLink shown={own.shown} onSwitch={own.onSwitch} />}
          </>
        )}
      </div>
      <p ref={lineRef} role="status" className={cn('scroll-mb-4 text-secondary', line && 'pb-1', note === 'failed' && !working ? 'text-status-danger' : working ? 'text-ink-3' : 'text-ink-2')} data-testid="post-role-ai-note">{line}</p>
    </div>
  )
}

/** After "Say what to change": the change is done, and one step back. The status line is always mounted, so it is read out. */
export function UndoLine({ show, onUndo }: { show: boolean; onUndo: () => void }) {
  const t = useHockiaAiT()
  return (
    <div className={cn('flex items-center px-2 text-secondary text-ink-2', show && '-mt-1')} data-testid="post-role-undo">
      <p role="status" className="min-w-0 flex-1">{show ? t('revise.changed') : null}</p>
      {show && (
        <button type="button" onClick={onUndo} className="flex min-h-11 shrink-0 items-center pl-4 font-semibold text-hockia-primary">
          {t('revise.undo')}
        </button>
      )}
    </div>
  )
}
