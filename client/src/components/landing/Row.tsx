import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLandingT } from '@/i18n/ns/landing'

const ROUND = 'flex h-11 w-11 items-center justify-center rounded-full border border-line bg-white text-ink-1 transition-[opacity,background-color] duration-200 hover:bg-surface-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-35'

/** The page's side edge: the first card of a row lines up with the words above it. */
export const EDGE = 'px-5 lg:px-[max(56px,calc((100vw-1440px)/2+56px))]'

/**
 * A row to swipe on phones, with arrows on a computer. It runs to the edges
 * of the screen. `id` changes when its content does: the row starts again.
 */
export default function Row({ id, head, between, children, className = '', testId, hidden }: { id?: string; head: ReactNode; between?: ReactNode; children: ReactNode; className?: string; testId?: string; hidden?: boolean }) {
  const t = useLandingT()
  const row = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: true })

  // The arrows know when there is nothing more on their side.
  useEffect(() => {
    const el = row.current
    if (!el) return
    const read = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
    read()
    el.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => {
      el.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
    }
  }, [id, children])

  const move = (side: 1 | -1) => {
    const el = row.current
    el?.scrollBy({ left: side * Math.max(320, el.clientWidth * 0.7), behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  return (
    <>
      <div className={`flex items-end gap-6 ${EDGE}`}>
        <div className="min-w-0 flex-1">{head}</div>
        <div className={`hidden gap-2 pb-1 ${edge.start && edge.end ? '' : 'lg:flex'}`}>
          <button type="button" aria-label={t('row.previous')} disabled={edge.start} onClick={() => move(-1)} className={ROUND}><ChevronLeft aria-hidden="true" className="h-5 w-5" /></button>
          <button type="button" aria-label={t('row.next')} disabled={edge.end} onClick={() => move(1)} className={ROUND}><ChevronRight aria-hidden="true" className="h-5 w-5" /></button>
        </div>
      </div>
      {between}
      <ul
        ref={row}
        key={id}
        role="list"
        data-testid={testId}
        aria-hidden={hidden || undefined}
        className={`flex snap-x scroll-px-5 overflow-x-auto [scrollbar-width:none] lg:scroll-px-[max(56px,calc((100vw-1440px)/2+56px))] [&::-webkit-scrollbar]:hidden ${EDGE} ${className}`}
      >
        {children}
      </ul>
    </>
  )
}
