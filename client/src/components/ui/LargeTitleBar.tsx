import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface LargeTitleBarProps {
  title: string
  /** One trailing 44px action (filters, edit, add) — never more. */
  trailing?: ReactNode
  /** Root tabs (navigation v2): the avatar that opens the drawer, before the title. */
  leading?: ReactNode
  className?: string
}

/** Below this a root title would read as a section title; then it truncates. */
const MIN_TITLE_PX = 24

/**
 * Tab-root header (Figma 03 Player: Opportunities, Community, Inbox).
 * iOS large title, 34/41 bold with −1.5% tracking, plus at most one action
 * on the right. Mobile only — desktop keeps its wider header (founder
 * ruling 2026-09-19 #4). A title too long for the space between its buttons
 * ("Oportunidades" at 375) shrinks to fit on the same line height.
 */
export function LargeTitleBar({ title, trailing, leading, className }: LargeTitleBarProps) {
  const ref = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const bar = el?.parentElement?.parentElement
    if (!el || !bar) return
    // Sub-pixel: scrollWidth rounds, and half a pixel is enough to cut the last letter.
    const cut = () => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const text = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect().width : 0
      return el.scrollWidth > el.clientWidth || text > el.getBoundingClientRect().width + 0.1
    }
    const fit = () => {
      el.style.fontSize = ''
      let size = parseFloat(getComputedStyle(el).fontSize)
      while (size > MIN_TITLE_PX && cut()) el.style.fontSize = `${--size}px`
    }
    fit()
    let live = true
    // The display font can arrive after the first paint and is wider.
    void document.fonts?.ready.then(() => { if (live) fit() })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    observer?.observe(bar)
    return () => { live = false; observer?.disconnect() }
  }, [title])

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
