import { bothRolesLabel } from '@/lib/identity'
import type { PersonRole } from '@/lib/applicationRole'
import { roleGradientStops } from '@/lib/communityCard'
import { cn } from '@/lib/utils'

/** Two dots in the role colours, main role first. Decoration: the words say it. */
function Dots({ first, ring }: { first: PersonRole; ring: string }) {
  const order: PersonRole[] = first === 'coach' ? ['coach', 'player'] : ['player', 'coach']
  return (
    <span aria-hidden="true" className="flex shrink-0 -space-x-[3px]">
      {order.map((r) => <span key={r} className={cn('h-[11px] w-[11px] rounded-full ring-[1.5px]', ring)} style={{ background: roleGradientStops(r)[0] }} />)}
    </span>
  )
}

/**
 * The mark of a person with two roles on rows and cards (two-roles-spec,
 * section 1): two dots and the short form, the main role first. Not a button.
 * The words are never cut in two: when dots and words do not fit on one line
 * (large text), the dots go.
 */
export function TwoRolesMark({ first, surface = 'light', className }: { first: PersonRole; surface?: 'light' | 'photo'; className?: string }) {
  const words = bothRolesLabel(first)
  if (surface === 'photo') {
    return (
      <span className={cn('flex h-[1.31em] flex-row-reverse flex-wrap items-center justify-end overflow-hidden text-[13px] font-semibold leading-[1.31] text-white', className)} data-testid="two-roles-mark">
        {'\u200b'}
        <span className="max-w-full truncate">{words}</span>
        <span className="flex h-full items-center py-px pl-[2px] pr-1.5"><Dots first={first} ring="ring-white/80" /></span>
      </span>
    )
  }
  return (
    <span className={cn('inline-flex w-fit max-w-full items-center gap-1.5 whitespace-nowrap rounded-full bg-surface-grouped px-2.5 py-[3px] text-caption font-semibold text-ink-1', className)} data-testid="two-roles-mark">
      <Dots first={first} ring="ring-white" />
      {words}
    </span>
  )
}
