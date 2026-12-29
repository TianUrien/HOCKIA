import { ChartCard } from './ChartCard'
import { TimeBars, type BarRow, type BarSeries } from './Bars'

interface TimeBarsCardProps {
  title: string
  hint?: string
  rows: BarRow[]
  series: BarSeries[]
  stacked?: boolean
  loading?: boolean
  aside?: React.ReactNode
}

/** Bars per day or week with their numbers under them, in the admin's chart frame. */
export function TimeBarsCard({ title, hint, rows, series, stacked, loading, aside }: TimeBarsCardProps) {
  const empty = rows.every((r) => series.every((s) => !Number(r[s.key])))
  return (
    <ChartCard title={title} hint={hint} aside={aside} loading={loading} empty={empty}>
      <TimeBars title={title} rows={rows} series={series} stacked={stacked} />
    </ChartCard>
  )
}
