import { useRef, type ReactNode } from 'react'
import { useFitTitle } from '@/hooks/useFitTitle'
import { cn } from '@/lib/utils'

interface LargeTitleBarProps {
  title: string
  /** At most two trailing 44px actions: the bell, then the page's own (founder 2026-12-28). */
  trailing?: ReactNode
  /** Root tabs (navigation v2): the avatar that opens the drawer, before the title. */
  leading?: ReactNode
  className?: string
}

/**
 * Tab-root header (Figma 03 Player: Opportunities, Community, Inbox).
 * iOS large title, 34/41 bold with −1.5% tracking, plus at most one action
 * on the right. Mobile only — desktop keeps its wider header (founder
 * ruling 2026-09-19 #4). A title too long for the space between its buttons
 * ("Oportunidades" at 375) shrinks to fit on the same line height.
 */
export function LargeTitleBar({ title, trailing, leading, className }: LargeTitleBarProps) {
  const ref = useRef<HTMLHeadingElement>(null)
  useFitTitle(ref, title)

  return (
    <div className={cn('flex items-center justify-between py-1 pr-2 lg:hidden', leading ? 'pl-2.5' : 'pl-5', className)}>
      <div className="flex min-w-0 items-center gap-2">
        {leading}
        {/* The 44 px line is shorter than a "g": the padding keeps its tail out of the cut, the margin gives the space back. */}
        <h1 ref={ref} className="-mb-1.5 min-w-0 truncate pb-1.5 text-large-title text-ink-1">{title}</h1>
      </div>
      {trailing ? <div className="flex shrink-0 items-center pl-2">{trailing}</div> : null}
    </div>
  )
}
