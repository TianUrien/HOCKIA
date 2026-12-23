import { ensureAiConsent } from '@/lib/aiConsent'
import { useRef, useState } from 'react'
import { ArrowUp, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'

export type ReviseResult = 'done' | 'failed' | 'limit'

/**
 * "Tell Hockia AI what to change" (Create with Hockia AI, slice 6, exports 3
 * and 7): one line above the primary button on a check screen. The member's
 * words go with the draft to the revise mode; the screen applies the new
 * draft. Nothing is posted or published from here.
 */
export function ReviseBar({ onRevise, testId = 'hockia-ai-revise' }: { onRevise: (instruction: string) => Promise<ReviseResult>; testId?: string }) {
  const t = useHockiaAiT()
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<ReviseResult | null>(null)
  const submit = async () => {
    const instruction = text.trim()
    if (instruction.length < 2 || busy) return
    if (!(await ensureAiConsent())) return
    setBusy(true)
    setState(null)
    const res = await onRevise(instruction).catch((): ReviseResult => 'failed')
    setBusy(false)
    setState(res === 'done' ? null : res)
    if (res === 'done') setText('')
  }
  return (
    <div className="pb-2.5" data-testid={testId}>
      <form
        onSubmit={(e) => { e.preventDefault(); void submit() }}
        // A tap anywhere on the pill types into it (UX review: the field alone is short).
        onClick={(e) => { if (e.target === e.currentTarget) inputRef.current?.focus() }}
        className="flex h-[52px] cursor-text items-center gap-2 rounded-full bg-white pl-4 pr-1 ring-[1.5px] ring-inset ring-brand-primary/40 focus-within:ring-brand-primary"
      >
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => { setText(e.target.value.slice(0, 300)); if (state) setState(null) }}
          placeholder={t('revise.placeholder')}
          aria-label={t('revise.label')}
          enterKeyHint="send"
          disabled={busy}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink-1 placeholder:text-ink-3 focus:outline-none disabled:opacity-60"
          data-testid={`${testId}-input`}
        />
        <button
          type="submit"
          disabled={busy || text.trim().length < 2}
          aria-label={t('revise.send')}
          className={cn("relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-primary text-white before:absolute before:-inset-0.5 before:content-[''] disabled:opacity-40")}
          data-testid={`${testId}-send`}
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <ArrowUp className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />}
        </button>
      </form>
      <p role="status" aria-live="polite" className={cn('min-h-0 px-2 pt-1.5 text-caption', state ? 'text-status-danger' : 'text-ink-3')} data-testid={`${testId}-state`}>
        {busy ? t('revise.working') : state === 'limit' ? t('revise.limit') : state === 'failed' ? t('revise.failed') : null}
      </p>
    </div>
  )
}
