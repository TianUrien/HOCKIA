import type { ReactNode, Ref } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The phone bar of a root tab once the page's own controls have scrolled away
 * (Community, Opportunities): it leaves on scroll down and returns on scroll
 * up with the header rules of useHideOnScroll. Never on screen together with
 * the controls it stands in for (UX lead 2026-12-19).
 */
export function CompactBar({ ref, shown, hidden, children, testId }: { ref?: Ref<HTMLDivElement>; shown: boolean; hidden: boolean; children: ReactNode; testId: string }) {
  return (
    <div
      ref={ref}
      inert={!shown || hidden}
      aria-hidden={!shown || hidden}
      className={`fixed inset-x-0 top-0 z-30 border-b border-line bg-surface-base/[0.96] pt-[env(safe-area-inset-top)] backdrop-blur-xl transition-[opacity,transform] duration-[250ms] ease-[cubic-bezier(.2,0,0,1)] motion-reduce:transition-none ${shown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      style={{ transform: hidden ? 'translate3d(0, -100%, 0)' : 'translate3d(0, 0, 0)' }}
      data-testid={testId}
    >
      <div className="relative flex h-[52px] items-center gap-2 px-4">{children}</div>
    </div>
  )
}

/**
 * The round 44 pt filters button, with how many filters are on. One tap works
 * while a search field has the keyboard up: the tap does not take the focus
 * (closing the keyboard moves the bar away before the click lands), and the
 * field lets go once the click has.
 */
export function FiltersButton({ count, label, onClick, expanded }: { count: number; label: string; onClick: () => void; expanded?: boolean }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        const field = document.activeElement
        if (field instanceof HTMLInputElement) field.blur()
        onClick()
      }}
      aria-expanded={expanded}
      aria-label={label}
      className={cn('relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-ink-1 transition-colors active:bg-surface-muted-pressed', count > 0 ? 'bg-hockia-soft' : 'bg-surface-muted')}
    >
      <SlidersHorizontal className="h-[22px] w-[22px]" strokeWidth={1.8} />
      {count > 0 && (
        <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-hockia-primary px-1 text-[11px] font-semibold leading-none text-white ring-2 ring-white">
          {count}
        </span>
      )}
    </button>
  )
}
