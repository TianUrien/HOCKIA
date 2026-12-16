import { useContext, type ReactNode } from 'react'
import { StackCoveredContext, useHideTabBar } from '@/lib/navChrome'
import { cn } from '@/lib/utils'

export interface ActionBarButton {
  key: string
  label: string
  /** Shown in the phone bar when the label is too long for half of it. The label stays the accessible name, so it must contain these words. */
  shortLabel?: string
  /** Accessible name when the label doesn't contain the short one: voice control finds a button by the words people see. */
  accessibleName?: string
  icon?: ReactNode
  onClick?: () => void
  disabled?: boolean
  /** primary = brand fill; secondary = white with hairline; tonal = brand soft (Invite as ambassador); done = soft green (Friends / Shortlisted). */
  tone: 'primary' | 'secondary' | 'tonal' | 'done'
  testId?: string
}

/**
 * Public profile action bar (Figma PR1 99:71): fixed at the bottom, never
 * hides; 52 pt buttons, white 92 % + blur, hairline on top. The tab bar steps
 * aside while it's shown (own profiles keep the tab bar and no action bar).
 */
export function ProfileActionBar({ buttons }: { buttons: ActionBarButton[] }) {
  const show = buttons.length > 0
  // Under a pushed screen (a visitor's Friends, Career, …) the bar is covered, so the tab bar returns.
  const covered = useContext(StackCoveredContext)
  useHideTabBar(show && !covered)
  if (!show) return null
  return (
    <>
      <div aria-hidden="true" className="h-[calc(100px+env(safe-area-inset-bottom))] lg:hidden" />
      <div
        className="fixed inset-x-0 bottom-0 z-40 flex gap-2.5 border-t-[0.5px] border-line bg-[rgba(255,255,255,0.92)] px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-[12px] lg:hidden"
        data-testid="profile-action-bar"
      >
        {buttons.map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={b.onClick}
            disabled={b.disabled}
            data-testid={b.testId}
            aria-label={b.accessibleName ?? (b.shortLabel && b.shortLabel !== b.label ? b.label : undefined)}
            className={cn(
              'flex h-[52px] min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-2 text-[16px] font-semibold leading-[18px] transition-transform duration-300 ease-[cubic-bezier(.34,1.36,.64,1)] active:scale-[0.97] disabled:opacity-70 max-[359px]:gap-1.5 max-[359px]:text-[14px]',
              b.tone === 'primary' && 'bg-hockia-primary text-white',
              b.tone === 'secondary' && 'border border-line bg-white text-ink-1',
              b.tone === 'tonal' && 'bg-brand-soft text-brand-primary',
              b.tone === 'done' && 'bg-positive-soft text-positive',
            )}
          >
            {b.icon && <span className="shrink-0">{b.icon}</span>} <span className="min-w-0">{b.shortLabel ?? b.label}</span>
          </button>
        ))}
      </div>
    </>
  )
}
