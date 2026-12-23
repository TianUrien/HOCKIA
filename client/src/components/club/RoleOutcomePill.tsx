import { useClubT } from '@/i18n/ns/club'
import { cn } from '@/lib/utils'

/** How a closed opportunity ended, for its own club or coach: on its card and on its applicants screen. */
export function RoleOutcomePill({ role, className }: { role: { closed_reason?: string | null; filled_via_hockia?: boolean | null }; className?: string }) {
  const t = useClubT()
  const viaHockia = role.closed_reason === 'filled' && Boolean(role.filled_via_hockia)
  const label = viaHockia
    ? t('clubRoles.outcome.filledHockia')
    : role.closed_reason === 'filled' ? t('clubRoles.outcome.filled')
      : role.closed_reason === 'withdrawn' ? t('clubRoles.outcome.withoutHiring') : t('clubRoles.outcome.closed')
  return <span className={cn('rounded-full px-2.5 py-[3px] text-caption font-semibold', viaHockia ? 'bg-positive-soft text-positive' : 'bg-surface-muted text-ink-2', className)} data-testid="club-role-outcome">{label}</span>
}
