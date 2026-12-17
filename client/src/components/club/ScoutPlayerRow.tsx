import { useRef, type ReactNode } from 'react'
import { Clock, FileText, PlaySquare } from 'lucide-react'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { FitBadge } from '@/components/ui/FitBadge'
import { getImageUrl } from '@/lib/imageUrl'
import { NationalityFlagsLine } from '@/components/ui/NationalityBadges'
import { playerPositionsLine } from '@/lib/clubRecruiting'
import { rowFactsLine, type ScoutRow } from '@/lib/findPlayers'
import { nationalityCountries } from '@/lib/nationality'
import { tRecruiting } from '@/i18n/ns/recruiting'
import type { Country } from '@/hooks/useCountries'

/**
 * One player row on Find players (D1.9) and Shortlist (D1.10): name,
 * positions (everyone here is a player), the fit chip alone (club-only; grey
 * = none), every flag + the EU badge + age on a line that wraps and is never
 * cut, club + league + availability, then the evidence or source line. The whole row opens the profile; the
 * trailing slot holds the row's one action.
 */
interface Props {
  row: ScoutRow
  countries: Country[]
  /** The line under the facts; icon picks from its kind. */
  meta: { kind: 'video' | 'career' | 'active' | 'custom'; text: string; icon?: ReactNode } | null
  below?: ReactNode
  trailing: ReactNode
  onOpen: () => void
  onLongPress?: () => void
  testId?: string
}

const ICON = { video: PlaySquare, career: FileText, active: Clock } as const

export function ScoutPlayerRow({ row, countries, meta, below, trailing, onOpen, onLongPress, testId = 'scout-row' }: Props) {
  const nationalities = nationalityCountries([row.nationality_country_id, row.nationality2_country_id], countries)
  const facts = rowFactsLine({
    currentClub: row.current_club,
    league: row.league,
    openToPlay: row.open_to_play,
    availableFrom: row.available_from,
    availabilityDuration: row.availabilityDuration,
  })
  const avatar = row.avatar_url ? getImageUrl(row.avatar_url, 'avatar-md') ?? row.avatar_url : null
  const Icon = meta && meta.kind !== 'custom' ? ICON[meta.kind] : null
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  const startPress = () => {
    if (!onLongPress) return
    longPressed.current = false
    pressTimer.current = setTimeout(() => { longPressed.current = true; onLongPress() }, 500)
  }
  const endPress = () => { if (pressTimer.current) clearTimeout(pressTimer.current); pressTimer.current = null }

  return (
    <div className="flex items-center gap-3 py-3 pl-5 pr-3.5" data-testid={testId}>
      <button
        type="button"
        onClick={() => { if (longPressed.current) { longPressed.current = false; return } onOpen() }}
        onContextMenu={onLongPress ? (e) => { e.preventDefault(); onLongPress() } : undefined}
        onTouchStart={startPress}
        onTouchEnd={endPress}
        onTouchMove={endPress}
        aria-haspopup={onLongPress ? 'menu' : undefined}
        className="flex min-w-0 flex-1 items-center gap-3 text-left [-webkit-touch-callout:none]"
      >
        <EntityAvatar src={avatar} name={row.full_name} role="player" size={52} className="shrink-0 self-start" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-semibold leading-[21px] text-ink-1">{row.full_name || 'Player'}</span>
          <span className="line-clamp-2 text-[14px] leading-[19px] text-ink-2">
            {playerPositionsLine({ role: row.role, position: row.position, secondaryPosition: row.secondary_position })}
          </span>
          {(row.fitState === 'green' || row.fitState === 'yellow') && <span className="flex pt-[3px]"><FitBadge state={row.fitState} /></span>}
          <NationalityFlagsLine nationalities={nationalities} tail={row.age !== null ? tRecruiting('findPlayers.age', { age: row.age }) : null} className="pt-[3px]" />
          {facts && <span className="line-clamp-2 pt-[3px] text-secondary text-ink-2" data-testid="scout-row-facts">{facts}</span>}
          {meta && (
            <span className="flex items-start gap-1.5 pt-[3px] text-secondary text-ink-3">
              {meta.icon ?? (Icon ? <Icon className="mt-[2px] h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" /> : null)}
              <span className="line-clamp-2">{meta.text}</span>
            </span>
          )}
          {below}
        </span>
      </button>
      <span className="shrink-0">{trailing}</span>
    </div>
  )
}
