import { Undo2 } from 'lucide-react'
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
