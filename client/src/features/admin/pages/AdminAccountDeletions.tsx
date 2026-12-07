/**
 * AdminAccountDeletions Page
 *
 * Why members delete their account (founder 2026-12-07). The delete screen
 * asks an optional reason and an optional note; the server keeps one
 * anonymous row per deleted account (role, country, account age, no name or
 * email, because the member asked for their data to be deleted).
 *
 * One RPC (admin_get_account_deletions) feeds the page. Test accounts are
 * left out. Deletions from before this shipped are not listed.
 */

import { useCallback, useEffect, useState } from 'react'
import { Clock, MessageSquare, RefreshCw, UserMinus } from 'lucide-react'
import { StatCard } from '../components/StatCard'
import { getAccountDeletions } from '../api/adminApi'
import type { AccountDeletionsReport } from '../api/adminApi'
import { formatAdminDateTime } from '../utils/formatDate'
import { pct } from '../utils/percent'
import { getRoleBadgeClasses } from '@/lib/roleColors'
import { logger } from '@/lib/logger'

type DaysFilter = 30 | 90 | 365

const PAGE_SIZE = 25

const REASON_LABELS: Record<string, string> = {
  not_found: "Didn't find what they were looking for",
  not_enough_activity: 'Not enough activity near them',
  too_many_notifications: 'Too many notifications or emails',
  bad_experience: 'Bad experience with another member',
  privacy: 'Privacy concerns',
  mistake_or_duplicate: 'Created by mistake or has another account',
  other: 'Other',
  none: 'No reason given',
}

const reasonLabel = (key: string | null) => REASON_LABELS[key ?? 'none'] ?? (key ?? '').replace(/_/g, ' ')

const ageLabel = (days: number | null | undefined) => {
  if (days == null) return 'Unknown'
  if (days === 0) return 'Same day'
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

export function AdminAccountDeletions() {
  const [report, setReport] = useState<AccountDeletionsReport | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [daysFilter, setDaysFilter] = useState<DaysFilter>(90)
  const [offset, setOffset] = useState(0)

  const load = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      setReport(await getAccountDeletions({ days: daysFilter, limit: PAGE_SIZE, offset }))
    } catch (err) {
      logger.error('[AdminAccountDeletions] load failed', err)
      setError(err instanceof Error ? err.message : 'Failed to load account deletions')
    } finally {
      setIsLoading(false)
    }
  }, [daysFilter, offset])

  useEffect(() => { void load() }, [load])

  const summary = report?.summary
  const total = summary?.total ?? 0
  const rows = report?.rows ?? []
  const maxReason = Math.max(1, ...(report?.by_reason ?? []).map((r) => r.count))

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6" data-testid="admin-account-deletions">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <UserMinus className="w-6 h-6 text-purple-600" />
            Account Deletions
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Why members delete their account. The answer is optional and each row is anonymous. Test accounts are left out.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={daysFilter}
            onChange={(e) => { setOffset(0); setDaysFilter(Number(e.target.value) as DaysFilter) }}
            aria-label="Time window"
            className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white"
          >
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 12 months</option>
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
        <StatCard label="Accounts deleted" value={total} icon={UserMinus} color="red" loading={isLoading && !report} />
        <StatCard
          label="Gave a reason"
          value={summary?.with_reason ?? 0}
          icon={MessageSquare}
          color="purple"
          loading={isLoading && !report}
          percent={{ value: pct(summary?.with_reason, total, 0), label: 'of deletions' }}
        />
        <StatCard label="Wrote a note" value={summary?.with_comment ?? 0} icon={MessageSquare} color="blue" loading={isLoading && !report} />
        <StatCard
          label="Typical account age"
          value={total === 0 ? 'No deletions yet' : ageLabel(summary?.median_account_age_days)}
          icon={Clock}
          color="amber"
          loading={isLoading && !report}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="bg-white border border-gray-200 rounded-xl p-4" data-testid="deletions-by-reason">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Reasons</h2>
          {(report?.by_reason ?? []).length === 0 ? (
            <p className="text-sm text-gray-500">No deletions in this window.</p>
          ) : (
            <ul className="space-y-2">
              {report!.by_reason.map((r) => (
                <li key={r.reason}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-700">{reasonLabel(r.reason)}</span>
                    <span className="font-medium text-gray-900">{r.count}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-gray-100">
                    <div className="h-1.5 rounded-full bg-purple-500" style={{ width: `${(r.count / maxReason) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white border border-gray-200 rounded-xl p-4" data-testid="deletions-by-role">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">By role</h2>
          {(report?.by_role ?? []).length === 0 ? (
            <p className="text-sm text-gray-500">No deletions in this window.</p>
          ) : (
            <ul className="space-y-2">
              {report!.by_role.map((r) => (
                <li key={r.role} className="flex items-center justify-between text-sm">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${getRoleBadgeClasses(r.role)}`}>{r.role}</span>
                  <span className="font-medium text-gray-900">{r.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-200">
          <h2 className="text-sm font-semibold text-gray-900">Deleted accounts</h2>
        </div>
        {rows.length === 0 ? (
          <p className="p-4 text-sm text-gray-500">{isLoading ? 'Loading' : 'No deletions in this window.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Role</th>
                  <th className="px-4 py-2">Country</th>
                  <th className="px-4 py-2">Account age</th>
                  <th className="px-4 py-2">Reason</th>
                  <th className="px-4 py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((row) => (
                  <tr key={row.id} data-testid="deletion-row">
                    <td className="px-4 py-2 whitespace-nowrap text-gray-600">{formatAdminDateTime(row.created_at)}</td>
                    <td className="px-4 py-2">
                      {row.role
                        ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${getRoleBadgeClasses(row.role)}`}>{row.role}</span>
                        : <span className="text-gray-400">Unknown</span>}
                    </td>
                    <td className="px-4 py-2 text-gray-700">{row.country ?? <span className="text-gray-400">Unknown</span>}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-700">{ageLabel(row.account_age_days)}</td>
                    <td className="px-4 py-2 text-gray-900">
                      {row.reason ? reasonLabel(row.reason) : <span className="text-gray-400">No reason given</span>}
                    </td>
                    <td className="px-4 py-2 text-gray-700 max-w-md whitespace-pre-wrap break-words">{row.comment ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-200 text-sm text-gray-600">
            <span>{offset + 1} to {Math.min(offset + PAGE_SIZE, total)} of {total}</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} disabled={offset === 0 || isLoading} className="px-3 py-1 border border-gray-200 rounded-lg disabled:opacity-50">Previous</button>
              <button type="button" onClick={() => setOffset(offset + PAGE_SIZE)} disabled={offset + PAGE_SIZE >= total || isLoading} className="px-3 py-1 border border-gray-200 rounded-lg disabled:opacity-50">Next</button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
