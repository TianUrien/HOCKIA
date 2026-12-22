import { positionLabel } from '@/lib/identity'
import { roleTeamLabel } from '@/lib/opportunityCopy'

interface RowLike {
  opportunity_type?: string | null
  position?: string | null
  gender?: string | null
}

/** The position an opportunity is for, as the app names it: "Midfielder", "Head coach". */
export function adminPositionLine(row: RowLike): string {
  return positionLabel(row.position) ?? 'Not set'
}

/**
 * The team under the position: "Women's", "Men's", "Mixed", "Girls", "Boys".
 * A coach opportunity adds "coach" unless the position already says it
 * ("Head coach"). Null when there is nothing to say.
 */
export function adminTeamLine(row: RowLike): string | null {
  const team = roleTeamLabel(row.gender)
  const saysCoach = /coach/i.test(positionLabel(row.position) ?? '')
  const coach = row.opportunity_type === 'coach' && !saysCoach
  if (team) return coach ? `${team}, coach` : team
  return coach ? 'Coach' : null
}

/** "Midfielder, Women's": one line for a title area. Null when neither is set. */
export function adminPositionAndTeam(row: RowLike): string | null {
  const position = positionLabel(row.position)
  const line = [position, adminTeamLine(row)].filter(Boolean).join(', ')
  return line || null
}

/**
 * Minutes from publishing to the first application. No application yet: a
 * dash. Under a minute is "<1m", never a dash: 0 is a real value (fault 59).
 * A negative value is a dash too.
 */
export function timeToFirstApp(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) return '—'
  const mins = Number(minutes)
  // published_at is stamped again when an opportunity reopens, so the first application can be before it: not known.
  if (mins < 0) return '—'
  if (mins < 1) return '<1m'
  if (mins < 60) return `${Math.round(mins)}m`
  if (mins < 1440) return `${Math.round(mins / 60)}h`
  return `${Math.round(mins / 1440)}d`
}
