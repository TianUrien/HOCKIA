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
  // The place never shrinks; it is only capped so the club keeps about 12
  // characters (fewer if the name is shorter). The club takes what is left
  // and truncates. Shrink ratios alone let the place lose width too (simulator).
  const keep = Math.min([...club].length, 12)
  return (
    <span className={cn('flex min-w-0 whitespace-nowrap', className)} data-testid={testId}>
      <span className="min-w-0 truncate">{club}</span>
      <span className="shrink-0">,&nbsp;</span>
      <span className="shrink-0 truncate" style={{ maxWidth: `calc(100% - ${keep + 1}ch)` }}>{place}</span>
    </span>
  )
}
