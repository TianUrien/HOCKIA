import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface LargeTitleBarProps {
  title: string
  /** One trailing 44px action (filters, edit, add) — never more. */
  trailing?: ReactNode
  /** Root tabs (navigation v2): the avatar that opens the drawer, before the title. */
  leading?: ReactNode
  className?: string
}

/**
 * Tab-root header (Figma 03 Player: Opportunities, Community, Inbox).
 * iOS large title, 34/41 bold with −1.5% tracking, plus at most one action
 * on the right. Mobile only — desktop keeps its wider header (founder
 * ruling 2026-09-19 #4).
 */
export function LargeTitleBar({ title, trailing, leading, className }: LargeTitleBarProps) {
  return (
    <div className={cn('flex items-center justify-between py-1 pr-2 lg:hidden', leading ? 'pl-2.5' : 'pl-5', className)}>
      <div className="flex min-w-0 items-center gap-2">
        {leading}
        <h1 className="min-w-0 truncate text-large-title text-ink-1">{title}</h1>
      </div>
      {trailing ? <div className="flex shrink-0 items-center">{trailing}</div> : null}
    </div>
  )
}
