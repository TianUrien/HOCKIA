import { ensureAiConsent } from '@/lib/aiConsent'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { fieldInput } from '@/components/ui/fieldClasses'
import { POST_NOTE_MAX, POST_NOTE_MIN, draftPost, type PostDraftFailure } from '@/lib/postDraft'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import { MascotAvatar } from './mascot'

type Phase = { step: 'ask' } | { step: 'drafting' } | { step: 'failed'; reason: PostDraftFailure }

function Turn({ children, thinking = false }: { children: React.ReactNode; thinking?: boolean }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border-2 border-[rgba(168,140,250,0.5)]">
        <MascotAvatar size={36} state={thinking ? 'thinking' : 'calm'} />
      </span>
      <div className="min-w-0 flex-1 pt-1">{children}</div>
    </div>
  )
}

/**
 * "Write a post with me" on Home (founder decision 3, 2026-12-11). The member
 * says what happened; Hockia AI writes the post and it opens in the Home
 * composer, filled, where the member edits it and posts. Nothing is posted
 * here. `onWritten` takes the post to the composer; `onWriteMyself` opens it empty.
 */
export function PostDraftComposer({ onWritten, onWriteMyself }: { onWritten: (post: string) => void; onWriteMyself: () => void }) {
  const t = useHockiaAiT()
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<Phase>({ step: 'ask' })
  const note = text.trim()

  const send = async () => {
    if (note.length < POST_NOTE_MIN || phase.step === 'drafting') return
    if (!(await ensureAiConsent())) return
    setPhase({ step: 'drafting' })
    try {
      const res = await draftPost(note)
      trackDbEvent('hockia_ai_post_draft', undefined, undefined, { result: res.post !== null ? 'draft' : res.reason })
      if (res.post !== null) { onWritten(res.post); return }
      setPhase({ step: 'failed', reason: res.reason })
    } catch (err) {
      logger.error('[PostDraftComposer] draft failed', err)
      trackDbEvent('hockia_ai_post_draft', undefined, undefined, { result: 'unavailable' })
      setPhase({ step: 'failed', reason: 'unavailable' })
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 lg:px-6" data-testid="hockia-ai-post-composer">
      <div className="flex flex-col gap-3 pt-1">
        <Turn thinking={phase.step === 'drafting'}>
          <p className="text-[16px] leading-[22px] text-ink-1">{t('postDraft.ask')}</p>
          <p className="mt-1 text-row text-ink-2">{t('postDraft.askNote')}</p>
        </Turn>

        <div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, POST_NOTE_MAX))}
            rows={4}
            disabled={phase.step === 'drafting'}
            placeholder={t('postDraft.placeholder')}
            aria-label={t('postDraft.inputLabel')}
            className={cn(fieldInput, 'h-auto resize-none py-3')}
            data-testid="hockia-ai-post-input"
          />
          {text.length >= POST_NOTE_MAX ? <p className="mt-1.5 text-row text-ink-2" role="status">{t('postDraft.maxReached', { max: POST_NOTE_MAX })}</p> : null}
          {phase.step === 'drafting' ? (
            <p className="mt-3 flex items-center gap-2 text-row text-ink-2" aria-live="polite"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t('postDraft.writing')}</p>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
              <button type="button" onClick={() => void send()} disabled={note.length < POST_NOTE_MIN} className="inline-flex h-11 items-center whitespace-nowrap rounded-full bg-brand-primary px-5 text-body font-semibold text-white disabled:opacity-40" data-testid="hockia-ai-post-send">{t('postDraft.send')}</button>
              <button type="button" onClick={onWriteMyself} className="inline-flex h-11 items-center whitespace-nowrap px-2 text-body font-semibold text-ink-2" data-testid="hockia-ai-post-myself">{t('postDraft.myself')}</button>
            </div>
          )}
        </div>

        {phase.step === 'failed' ? (
          <Turn>
            <p className="text-[16px] leading-[22px] text-ink-1" data-testid="hockia-ai-post-failed">{phase.reason === 'limit' ? t('postDraft.limit') : t('postDraft.unavailable')}</p>
          </Turn>
        ) : null}
      </div>
    </div>
  )
}
