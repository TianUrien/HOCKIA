import { ChartCard } from './ChartCard'
import { PartsBar } from './Bars'
import { shareLabel } from '../../lib/adminCharts'

export interface BarPart {
  label: string
  value: number
  color: string
}

interface PartsBarCardProps {
  title: string
  hint?: string
  parts: BarPart[]
  /** Word after the total ("members", "roles"). */
  totalLabel: string
  /** Overrides the sum of the parts (e.g. total users when the parts are a subset). */
  total?: number
  loading?: boolean
  aside?: React.ReactNode
}

/**
 * The total, one bar split in its parts, and a list with every part's count
 * and share. A part with zero has no colour in the bar but stays in the list,
 * so "Umpires 0" is still visible.
 */
export function PartsBarCard({ title, hint, parts, totalLabel, total, loading, aside }: PartsBarCardProps) {
  const whole = total ?? parts.reduce((n, p) => n + Math.max(0, p.value), 0)
  return (
    <ChartCard title={title} hint={hint} aside={aside} loading={loading} empty={whole === 0} height={200}>
      <PartsBar parts={parts} total={whole} label={totalLabel} />
      <ul className="mt-4 space-y-1.5" data-testid="parts-list">
        {parts.map((p) => (
          <li key={p.label} className="flex items-start gap-2 text-sm">
            <span className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: p.color }} aria-hidden="true" />
            <span className="min-w-0 flex-1 text-gray-700">{p.label}</span>
            <span className="tabular-nums text-gray-900">{p.value.toLocaleString()}</span>
            <span className="w-10 text-right tabular-nums text-xs leading-5 text-gray-500">{shareLabel(p.value, whole)}</span>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}
