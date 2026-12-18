import { cn } from '@/lib/utils'

/**
 * "Club name, 🇩🇪 City" on one line, where the place never disappears: the
 * club name gives way first (ellipsis) down to about 12 characters, and only
 * then does the place truncate. A long club name used to push the flag and
 * city out of the line (long-name check on staging, 2026-12-18).
 */
export function ClubPlaceLine({ club, place, className, testId }: { club: string; place?: string | null; className?: string; testId?: string }) {
  if (!place) return <span className={cn('block truncate', className)} data-testid={testId}>{club}</span>
  if (!club) return <span className={cn('block truncate', className)} data-testid={testId}>{place}</span>
  return (
    <span className={cn('flex min-w-0 whitespace-nowrap', className)} data-testid={testId}>
      {/* Shrinks a thousand times faster than the place, but not below ~12 characters. */}
      <span className="truncate [flex-shrink:1000]" style={{ minWidth: `${Math.min([...club].length, 12)}ch` }}>{club}</span>
      <span className="shrink-0">,&nbsp;</span>
      <span className="min-w-0 truncate">{place}</span>
    </span>
  )
}
