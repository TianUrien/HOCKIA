/**
 * AdminHockiaAiFeedback Page
 *
 * How members rate Hockia AI answers (thumbs up / down in the chat):
 *   - the share of answers rated, and the share rated helpful
 *   - why answers were rated down, and which kind of answer gets rated down
 *   - every rating with the question and the answer the member saw
 *
 * One RPC (admin_get_hockia_ai_feedback) feeds the whole page. Test accounts
 * are left out of every number.
 */

import { useCallback, useEffect, useState } from 'react'
import { MessagesSquare, RefreshCw, ThumbsDown, ThumbsUp, Users } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { StatCard } from '../components/StatCard'
import { getHockiaAiFeedback } from '../api/adminApi'
import type { HockiaAiFeedbackReport, HockiaAiFeedbackRow } from '../api/adminApi'
import { logger } from '@/lib/logger'
import { pct } from '../utils/percent'
import { getRoleBadgeClasses } from '@/lib/roleColors'

type DaysFilter = 7 | 30 | 90
type RatingFilter = 'all' | 'up' | 'down'

/**
 * DD/MM/YYYY of the UTC day. The report buckets "Ratings per day" by UTC day, so the list
 * uses the same day: a rating made late in the evening must not sit on two different dates.
 * Accepts the chart's 'YYYY-MM-DD' and a row's full timestamp.
 */
function utcDayLabel(value: string): string {
  const d = new Date(value)
  if (isNaN(d.getTime())) return '—'
  const [yyyy, mm, dd] = d.toISOString().slice(0, 10).split('-')
  return `${dd}/${mm}/${yyyy}`
}

const PAGE_SIZE = 25

const REASON_LABELS: Record<string, string> = {
  wrong: 'Wrong information',
  not_asked: 'Not what I asked',
  vague: 'Too vague',
  offensive: 'Offensive or harmful',
  other: 'Something else',
  none: 'No reason given',
}

const KIND_LABELS: Record<string, string> = {
  text: 'Text answer',
  results: 'Search results',
  no_results: 'No results',
  soft_error: 'Could not answer',
  clarifying_question: 'Clarifying question',
  canned_redirect: 'App help',
  recommendation: 'Recruiting recommendations',
  opportunity_results: 'Open roles',
  cap_reached: 'Daily limit reached',
  unknown: 'Unknown',
}

const label = (map: Record<string, string>, key: string) => map[key] ?? key.replace(/_/g, ' ')

export function AdminHockiaAiFeedback() {
  const [report, setReport] = useState<HockiaAiFeedbackReport | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [daysFilter, setDaysFilter] = useState<DaysFilter>(30)
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>('all')
  const [offset, setOffset] = useState(0)
  const [expandedRow, setExpandedRow] = useState<string | null>(null)

  const load = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      setReport(await getHockiaAiFeedback({
        days: daysFilter,
        rating: ratingFilter === 'all' ? null : ratingFilter,
        limit: PAGE_SIZE,
        offset,
      }))
    } catch (err) {
      logger.error('[AdminHockiaAiFeedback] fetch failed', err)
      setError(err instanceof Error ? err.message : 'Failed to load Hockia AI feedback')
    } finally {
      setIsLoading(false)
    }
  }, [daysFilter, ratingFilter, offset])

  useEffect(() => { document.title = 'Hockia AI Feedback | Hockia Admin' }, [])
  useEffect(() => { void load() }, [load])

  const summary = report?.summary
  const helpfulPct = pct(summary?.up, summary?.total)

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6" data-testid="admin-hockia-ai-feedback">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <ThumbsUp className="w-6 h-6 text-purple-600" />
            Hockia AI Feedback
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            How members rate Hockia AI answers in the chat. Test accounts are left out.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={daysFilter}
            onChange={(e) => { setOffset(0); setDaysFilter(Number(e.target.value) as DaysFilter) }}
            aria-label="Time window"
            className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
          <button
            type="button"
            onClick={() => void load()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-lg px-3 py-1.5 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Rated helpful"
          value={helpfulPct == null ? 'No ratings yet' : `${helpfulPct}%`}
          icon={ThumbsUp}
          color="green"
          loading={isLoading && !report}
        />
        <StatCard
          label="Answers rated"
          value={summary?.total ?? 0}
          icon={MessagesSquare}
          color="purple"
          loading={isLoading && !report}
          percent={{ value: pct(summary?.total, summary?.answered, 1), label: `of ${(summary?.answered ?? 0).toLocaleString()} answers` }}
        />
        <StatCard
          label="Rated not helpful"
          value={summary?.down ?? 0}
          icon={ThumbsDown}
          color="red"
          loading={isLoading && !report}
          percent={{ value: pct(summary?.down, summary?.total), label: 'of rated answers' }}
        />
        <StatCard
          label="Members who rated"
          value={summary?.members ?? 0}
          icon={Users}
          color="blue"
          loading={isLoading && !report}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-700">Ratings per day</h2>
          <p className="text-xs text-gray-500 mb-3">Days are counted in UTC, here and in the list below.</p>
          {!report || report.daily.length === 0 ? (
            <div className="text-sm text-gray-500 py-10 text-center">No ratings in this window.</div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.daily} margin={{ top: 5, right: 12, left: -8, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#6B7280' }} tickFormatter={(d: string) => utcDayLabel(d).slice(0, 5)} />
                  <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: '0.5rem', fontSize: '12px' }} labelFormatter={(d) => utcDayLabel(String(d))} />
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="up" name="Helpful" stackId="r" fill="#10B981" />
                  <Bar dataKey="down" name="Not helpful" stackId="r" fill="#EF4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">Why answers were rated not helpful</h2>
          {!report || report.by_reason.length === 0 ? (
            <div className="text-sm text-gray-500 py-10 text-center">No answers rated not helpful in this window.</div>
          ) : (
            <ul className="space-y-2.5" data-testid="hockia-ai-feedback-reasons">
              {report.by_reason.map((r) => {
                const share = pct(r.count, summary?.down) ?? 0
                return (
                  <li key={r.reason}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-800">{label(REASON_LABELS, r.reason)}</span>
                      <span className="text-gray-500 tabular-nums">{r.count.toLocaleString()} ({share}%)</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-gray-100">
                      <div className="h-1.5 rounded-full bg-red-400" style={{ width: `${share}%` }} />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SplitTable title="By kind of answer" rows={(report?.by_kind ?? []).map((r) => ({ key: r.kind, name: label(KIND_LABELS, r.kind), up: r.up, down: r.down }))} />
        <SplitTable title="By member role" rows={(report?.by_role ?? []).map((r) => ({ key: r.role, name: r.role, up: r.up, down: r.down }))} />
      </div>

      <div className="bg-white border border-gray-200 rounded-xl">
        <div className="p-5 border-b border-gray-100 flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-700">Ratings</h2>
            <p className="text-xs text-gray-500 mt-0.5">Open a row to read the question and the answer the member saw.</p>
          </div>
          <div className="flex items-center gap-1 text-xs">
            {(['all', 'down', 'up'] as RatingFilter[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => { setOffset(0); setRatingFilter(r) }}
                aria-pressed={ratingFilter === r}
                className={[
                  'px-2.5 py-1 rounded-md font-medium transition',
                  ratingFilter === r ? 'bg-purple-100 text-purple-700' : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50',
                ].join(' ')}
              >
                {r === 'all' ? 'All' : r === 'down' ? 'Not helpful' : 'Helpful'}
              </button>
            ))}
          </div>
        </div>

        {isLoading && !report ? (
          <div className="p-6 space-y-2">
            <div className="h-12 bg-gray-50 rounded animate-pulse" />
            <div className="h-12 bg-gray-50 rounded animate-pulse" />
          </div>
        ) : !report || report.rows.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-500">No ratings match this filter.</div>
        ) : (
          <>
            <ul className="divide-y divide-gray-100">
              {report.rows.map((row) => (
                <RatingRow key={row.id} row={row} expanded={expandedRow === row.id} onToggle={() => setExpandedRow(expandedRow === row.id ? null : row.id)} />
              ))}
            </ul>
            <div className="p-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
              <span>
                {offset + 1} to {Math.min(offset + report.rows.length, report.rows_total)} of {report.rows_total.toLocaleString()}
              </span>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} disabled={offset === 0} className="px-2 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-40">Previous</button>
                <button type="button" onClick={() => setOffset(offset + PAGE_SIZE)} disabled={offset + report.rows.length >= report.rows_total} className="px-2 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-40">Next</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function SplitTable({ title, rows }: { title: string; rows: { key: string; name: string; up: number; down: number }[] }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <h2 className="text-sm font-semibold text-gray-700 mb-3">{title}</h2>
      {rows.length === 0 ? (
        <div className="text-sm text-gray-500 py-6 text-center">No ratings in this window.</div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="pb-2 font-medium" />
              <th className="pb-2 text-right font-medium">Helpful</th>
              <th className="pb-2 text-right font-medium">Not helpful</th>
              <th className="pb-2 text-right font-medium">Helpful %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="py-2 capitalize text-gray-800">{r.name}</td>
                <td className="py-2 text-right tabular-nums text-gray-700">{r.up.toLocaleString()}</td>
                <td className="py-2 text-right tabular-nums text-gray-700">{r.down.toLocaleString()}</td>
                <td className="py-2 text-right tabular-nums text-gray-500">{pct(r.up, r.up + r.down) ?? 0}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function RatingRow({ row, expanded, onToggle }: { row: HockiaAiFeedbackRow; expanded: boolean; onToggle: () => void }) {
  const down = row.rating === 'down'
  return (
    <li data-testid="hockia-ai-feedback-row">
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="w-full text-left px-5 py-3 hover:bg-gray-50 flex items-start gap-3">
        <span className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${down ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>
          {down ? <ThumbsDown className="w-3.5 h-3.5" aria-label="Not helpful" /> : <ThumbsUp className="w-3.5 h-3.5" aria-label="Helpful" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-gray-900">{row.question ?? 'No question saved'}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
            <span className="font-medium text-gray-700">{row.member_name ?? row.user_id.slice(0, 8)}</span>
            {row.member_role && <span className={`inline-flex items-center px-2 py-0.5 rounded-full font-medium ${getRoleBadgeClasses(row.member_role)}`}>{row.member_role}</span>}
            {down && <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-50 text-red-700 font-medium">{label(REASON_LABELS, row.reason ?? 'none')}</span>}
            {row.language && <span className="uppercase">{row.language}</span>}
            <span>{utcDayLabel(row.created_at)}</span>
          </span>
          {row.comment && <span className="mt-1 block text-sm text-gray-700">“{row.comment}”</span>}
        </span>
      </button>
      {expanded && (
        <div className="px-5 pb-4 pl-14 space-y-3 text-sm">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Question</div>
            <p className="mt-1 whitespace-pre-wrap text-gray-800">{row.question ?? 'Not saved'}</p>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Answer ({label(KIND_LABELS, row.answer_kind ?? 'unknown')})</div>
            <p className="mt-1 whitespace-pre-wrap text-gray-800">{row.answer ?? 'Not saved'}</p>
          </div>
        </div>
      )}
    </li>
  )
}
