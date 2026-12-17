import { ChevronDown } from 'lucide-react'
import { useRecruitingT } from '@/i18n/ns/recruiting'

/**
 * The one recruiting-context control (Figma U1 203:1764, ruling 16 Oct
 * 2026): an outlined pill "Ranked for <context>" that opens the Ranked for
 * sheet. Same pill on Community, Find players, Shortlist and Saved candidates.
 */
export function RankedForPill({ label, onClick, testId = 'ranked-for-pill', className, pending = false }: { label: string; /** The context is still being read: a shape instead of a name, never "Not set". */ pending?: boolean; onClick: () => void; testId?: string; className?: string }) {
  const t = useRecruitingT()
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-busy={pending || undefined}
      className={`relative before:absolute before:content-[''] before:inset-x-0 before:-top-[13px] before:bottom-0 inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-line bg-white py-1.5 pl-3 pr-2.5 text-[13px] leading-[18px] transition-colors hover:border-ink-4 ${className ?? ''}`}
      aria-label={pending ? t('rankedForPill.prefix') : t('rankedForPill.ariaLabel', { label })}
      data-testid={testId}
    >
      <span className="shrink-0 text-ink-2">{t('rankedForPill.prefix')}</span>
      {pending
        ? <span aria-hidden="true" className="h-3 w-28 animate-pulse rounded bg-surface-muted-pressed motion-reduce:animate-none" data-testid={`${testId}-pending`} />
        : <span className="min-w-0 truncate font-semibold text-ink-1">{label}</span>}
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-2" strokeWidth={2} aria-hidden="true" />
    </button>
  )
}
