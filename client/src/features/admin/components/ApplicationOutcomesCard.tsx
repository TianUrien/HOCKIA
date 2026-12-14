import { DonutChartCard } from './charts/DonutChartCard'
import { shareLabel } from '../lib/adminCharts'
import { groupOutcomes, summarizeOutcomes } from '../lib/applicationOutcomes'
import type { ApplicationStatusCount } from '../types'

interface ApplicationOutcomesCardProps {
  rows: readonly ApplicationStatusCount[]
  loading?: boolean
  error?: string | null
}

/**
 * Admin › Opportunities: where applications end up (Fit, Maybe, Not a fit,
 * No reply, …) across every opportunity that matches the page filters.
 */
export function ApplicationOutcomesCard({ rows, loading, error }: ApplicationOutcomesCardProps) {
  const buckets = groupOutcomes(rows)
  const summary = summarizeOutcomes(buckets)

  const aside = error ? (
    <span className="text-xs text-red-600">Could not load the breakdown</span>
  ) : summary.total > 0 ? (
    <div className="text-right text-xs text-gray-500" data-testid="application-outcomes-summary">
      <p>
        Club replied <span className="font-semibold text-gray-900 tabular-nums">{shareLabel(summary.replied, summary.total)}</span>
      </p>
      <p>
        Expired without reply <span className="font-semibold text-gray-900 tabular-nums">{shareLabel(summary.expired, summary.total)}</span>
      </p>
    </div>
  ) : undefined

  return (
    <div data-testid="application-outcomes">
      <DonutChartCard
        title="Applications by outcome"
        hint="Every application to the opportunities that match the filters, not only this page. Hidden accounts are not counted."
        slices={buckets.map((b) => ({ label: b.label, value: b.count, color: b.color }))}
        centerLabel="applications"
        loading={loading}
        aside={aside}
      />
    </div>
  )
}
