import { usePressSpring } from '@/hooks/usePressSpring'
import { cn } from '@/lib/utils'
// Same glass as the profile hero's Share/Settings (lib/communityCard GLASS), inlined to keep this header button light.
const GLASS_CIRCLE = 'border border-white/20 bg-[rgba(15,15,20,0.35)] backdrop-blur-[20px] backdrop-saturate-[1.8] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import { useHockiaAiSuggestion } from './hockiaAiSuggestionStore'

/**
 * Hockia AI · header button (Figma 178:25): 44 pt hit, the mascot head in a
 * soft ring. `hasSuggestion` = the active head + a brand dot — only when
 * Hockia AI has something real and new for this user, never a fake nudge.
 * Lit by hockiaAiSuggestionStore (applicants waiting, a profile step, new
 * opportunities); `hasSuggestion` overrides it.
 * `glass`: on a photo hero, the face sits in the same glass circle as Share
 * and Settings (design 2026-12-12), with no ring.
 */
export function HockiaAiButton({ onClick, hasSuggestion: forced, className, testId = 'hockia-ai-button', glass = false }: { onClick: () => void; hasSuggestion?: boolean; className?: string; testId?: string; glass?: boolean }) {
  const t = useHockiaAiT()
  const press = usePressSpring<HTMLButtonElement>()
  const fresh = useHockiaAiSuggestion((s) => s.fresh !== null)
  const hasSuggestion = forced ?? fresh
  const state = hasSuggestion ? 'active' : 'calm'
  return (
    <button
      ref={press.ref}
      type="button"
      onClick={onClick}
      {...press.handlers}
      aria-label={hasSuggestion ? t('button.newLabel') : t('button.askLabel')}
      className={cn('relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full [transform-origin:center]', glass && GLASS_CIRCLE, className)}
      data-testid={testId}
    >
      {!glass && <span className="absolute inset-[3px] rounded-full" style={{ boxShadow: hasSuggestion ? '0 0 0 2px rgba(167,139,250,0.55), 0 0 12px rgba(167,139,250,0.6)' : '0 0 0 1.5px rgba(167,139,250,0.35)' }} aria-hidden="true" />}
      <img
        src={`/hockia-ai/button_${state}_96.webp`}
        srcSet={`/hockia-ai/button_${state}_96.webp 1x, /hockia-ai/button_${state}_192.webp 2x, /hockia-ai/button_${state}_288.webp 3x`}
        alt=""
        width={36}
        height={36}
        className={cn('relative rounded-full', glass ? 'h-8 w-8' : 'h-[36px] w-[36px]')}
        draggable={false}
      />
      {hasSuggestion && <span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-white bg-brand-primary" aria-hidden="true" data-testid="hockia-ai-dot" />}
    </button>
  )
}
