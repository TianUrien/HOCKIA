import { ChevronDown } from 'lucide-react'
import { RankedForControl } from '@/components/recruiting/RankedForControl'
import { useScoutingContext } from '@/hooks/useScouting'
import { contextFitTarget } from '@/lib/findPlayers'
import { clubViewSortOptions } from '@/lib/communityClubView'
import type { SortOption } from './communityFilters'
import { useCommunityT } from '@/i18n/ns/community'

/**
 * Community · club view header (Figma D1.17 352:995): "Players" with the sort
 * ("Best fit" while a player context ranks the grid) and the "Ranked for"
 * pill (the shared RankedForControl, Figma U1), the one context control.
 * Phone only; clubs and coaches who recruit (the page gates it). Replaces
 * the "Match for" context chip on this screen — same context, v2 styling.
 */
export function ClubViewPlayersHeader({ sort, onSort, titlePending = false }: { /** Not known yet whether this page will list players. */ titlePending?: boolean; sort: SortOption; onSort: (s: SortOption) => void }) {
  const t = useCommunityT()
  const scouting = useScoutingContext()
  const fitActive = !!contextFitTarget(scouting.ctx)
  const options = clubViewSortOptions(fitActive)

  return (
    <div className="mb-3 lg:hidden" data-testid="club-view-players-header">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[22px] font-bold leading-7 text-ink-1">{titlePending ? <span className="block h-5 w-24 animate-pulse rounded bg-surface-muted motion-reduce:animate-none" /> : t('clubView.title')}</h2>
        {scouting.pending ? (
          <span aria-hidden="true" className="flex min-h-[36px] items-center" data-testid="club-view-sort-pending">
            <span className="h-4 w-16 animate-pulse rounded bg-surface-muted motion-reduce:animate-none" />
          </span>
        ) : (
        <label className="relative flex shrink-0 items-center text-[15px] font-semibold text-hockia-primary">
          <span className="sr-only">{t('clubView.sortBy')}</span>
          <select
            value={sort}
            onChange={(e) => onSort(e.target.value as SortOption)}
            className="min-h-[36px] cursor-pointer appearance-none border-0 bg-transparent py-0 pl-1 pr-6 text-right [text-align-last:right] text-[15px] font-semibold text-hockia-primary focus:outline-none focus-visible:ring-0"
            data-testid="club-view-sort"
          >
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-0 h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
        </label>
        )}
      </div>
      <div className="pt-1.5">
        <RankedForControl kind="player" />
      </div>
    </div>
  )
}
