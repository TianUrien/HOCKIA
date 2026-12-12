import { Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tHockiaAi } from '@/i18n/ns/hockiaAi'

/**
 * "Filled by Hockia AI" (Create with Hockia AI, slice 6, export 17): beside a
 * field the screen fill wrote. The screen hides it once the member changes
 * that field, so what is left marked is what they have not checked yet.
 */
export function AiFilledMark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-brand-soft px-2 text-[12px] font-semibold text-brand-primary', className)} data-testid="ai-filled-mark">
      <Sparkles className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
      {tHockiaAi('filled.mark')}
    </span>
  )
}

/**
 * One message per fill (UX 2026-12-12): replaces the fill toast on the step
 * the fill ran on. "here" when every filled field is on this step; kept adds
 * that the member's own choices stayed. role="status" announces it once; a
 * new fill replaces it.
 */
export function AiFilledBanner({ count, here, kept }: { count: number; here: boolean; kept: boolean }) {
  const text = `${tHockiaAi(here ? 'filled.bannerHere' : 'filled.bannerAcross', { count })}${kept ? ` ${tHockiaAi('screenFill.kept')}` : ''}`
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-[16px] bg-brand-soft px-3.5 py-3" data-testid="ai-filled-banner">
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" strokeWidth={2.25} aria-hidden="true" />
      <p className="text-row text-ink-1">{text}</p>
    </div>
  )
}
