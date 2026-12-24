/**
 * AdminEngagement Page
 * 
 * User engagement analytics dashboard showing time-in-app, sessions, and activity.
 */

import { useEffect, useState, useCallback } from 'react'
import { formatAdminDate } from '../utils/formatDate'
import { Link } from 'react-router-dom'
import {
  Clock,
  RefreshCw,
  Users,
  Calendar,
  Activity,
  TrendingUp,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react'
import { StatCard } from '../components/StatCard'
import { TrendAreaCard } from '../components/charts/TrendAreaCard'
import { DonutChartCard } from '../components/charts/DonutChartCard'
import { StackedBarsCard } from '../components/charts/StackedBarsCard'
import { SERIES_COLORS, shortDay, toWeekly } from '../lib/adminCharts'
import { pct } from '../utils/percent'
import { DataTable } from '../components/DataTable'
import type { Column } from '../components/DataTable'
import {
  getEngagementSummary,
  getUserEngagement,
  getEngagementTrends,
} from '../api/adminApi'
import type {
  EngagementSummary,
  UserEngagementItem,
  EngagementTrend,
  UserEngagementSearchParams,
} from '../types'
import { logger } from '@/lib/logger'

type DaysFilter = 7 | 30 | 90
type SortField = 'total_time' | 'active_days' | 'sessions' | 'last_active'

const PAGE_SIZE = 20

export function AdminEngagement() {
  const [summary, setSummary] = useState<EngagementSummary | null>(null)
  const [users, setUsers] = useState<UserEngagementItem[]>([])
  const [trends, setTrends] = useState<EngagementTrend[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  
  // Filters and sorting
  const [daysFilter, setDaysFilter] = useState<DaysFilter>(30)
  const [sortField] = useState<SortField>('total_time')
  const [sortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)

  const fetchData = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    
    try {
      const params: UserEngagementSearchParams = {
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
        sort_by: sortField,
        sort_dir: sortDir,
        days: daysFilter,
      }
      
      const [summaryData, usersData, trendsData] = await Promise.all([
        getEngagementSummary(),
        getUserEngagement(params),
        getEngagementTrends(daysFilter),
      ])
      
      setSummary(summaryData)
      setUsers(usersData.users)
      setTotalCount(usersData.totalCount)
      setTrends(trendsData)
    } catch (err) {
      logger.error('[AdminEngagement] Failed to fetch data:', err)
      setError(err instanceof Error ? err.message : 'Failed to load engagement data')
    } finally {
      setIsLoading(false)
    }
  }, [daysFilter, sortField, sortDir, page])

  useEffect(() => {
    document.title = 'User Engagement | Hockia Admin'
    fetchData()
  }, [fetchData])

  const formatTime = (minutes: number): string => {
    if (minutes < 60) return `${Math.round(minutes)}m`
    const hours = Math.floor(minutes / 60)
    const mins = Math.round(minutes % 60)
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
  }

  const formatDate = (dateStr: string | null): string => {
    if (!dateStr) return 'Never'
    const date = new Date(dateStr)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
    
    if (diffDays === 0) return 'Today'
    if (diffDays === 1) return 'Yesterday'
    if (diffDays < 7) return `${diffDays} days ago`
    return formatAdminDate(date)
  }

  // Chart rows: one per day with an axis label; minutes rolled into weeks.
  const trendRows = trends.map((t) => ({ ...t, label: shortDay(t.date) }))
  const weeklyMinutes = toWeekly(trends, 'date', ['total_minutes'])

  // Table columns
  const columns: Column<UserEngagementItem>[] = [
    {
      key: 'display_name',
      label: 'User',
      render: (_value, row) => (
        <div className="flex items-center gap-3">
          {row.avatar_url ? (
            <img
              src={row.avatar_url}
              alt=""
              className="w-8 h-8 rounded-full object-cover"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-purple-100 flex items-center justify-center">
              <Users className="w-4 h-4 text-purple-600" />
            </div>
          )}
          <div>
            <div className="font-medium text-gray-900">{row.display_name}</div>
            <div className="text-xs text-gray-500">{row.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Role',
      render: (_value, row) => (
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
          row.role === 'player' ? 'bg-[#EFF6FF] text-[#2563EB]' :
          row.role === 'coach' ? 'bg-[#F0FDFA] text-[#0f766e]' :
          row.role === 'club' ? 'bg-[#FFF7ED] text-[#c2410c]' :
          row.role === 'brand' ? 'bg-[#FFF1F2] text-[#be123c]' :
          row.role === 'umpire' ? 'bg-[#FEFCE8] text-[#A16207]' :
          'bg-gray-100 text-gray-600'
        }`}>
          {row.role}
        </span>
      ),
    },
    {
      key: 'total_time_minutes',
      label: 'Time in App',
      render: (_value, row) => (
        <span className="font-mono text-sm">{formatTime(row.total_time_minutes)}</span>
      ),
    },
    {
      key: 'active_days',
      label: 'Active Days',
      render: (_value, row) => (
        <span className="font-mono text-sm">{row.active_days}</span>
      ),
    },
    {
      key: 'total_sessions',
      label: 'Sessions',
      render: (_value, row) => (
        <span className="font-mono text-sm">{row.total_sessions}</span>
      ),
    },
    {
      key: 'avg_session_minutes',
      label: 'Avg Session',
      render: (_value, row) => (
        <span className="font-mono text-sm">{formatTime(row.avg_session_minutes)}</span>
      ),
    },
    {
      key: 'last_active_at',
      label: 'Last Active',
      render: (_value, row) => (
        <span className="text-sm text-gray-600">{formatDate(row.last_active_at)}</span>
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (_value, row) => (
        <Link
          // The member's id, not their email: no personal data in the address,
          // and the link still works when opened in a new tab.
          to={`/admin/directory?profile=${row.user_id}`}
          className="text-purple-600 hover:text-purple-800"
          title="View user details"
        >
          <ExternalLink className="w-4 h-4" />
        </Link>
      ),
    },
  ]

  // Calculate trend chart data

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
        <AlertTriangle className="w-8 h-8 text-red-500 mx-auto mb-3" />
        <h2 className="text-lg font-semibold text-red-800 mb-2">Failed to load engagement data</h2>
        <p className="text-sm text-red-600 mb-4">{error}</p>
        <button
          onClick={fetchData}
          className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
        >
          Try Again
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">User Engagement</h1>
          <p className="text-sm text-gray-500 mt-1">
            Track time-in-app, sessions, and user activity patterns
          </p>
        </div>
        <button
          onClick={fetchData}
          disabled={isLoading}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Active Users (7d)"
          value={summary?.total_active_users_7d ?? 0}
          icon={Users}
          color="purple"
          loading={isLoading}
          percent={{ value: pct(summary?.total_active_users_7d, summary?.total_users), label: 'of total users' }}
        />
        <StatCard
          label="Total Time (7d)"
          value={formatTime(summary?.total_time_minutes_7d ?? 0)}
          icon={Clock}
          color="blue"
          loading={isLoading}
        />
        <StatCard
          label="Sessions (7d)"
          value={summary?.total_sessions_7d ?? 0}
          icon={Activity}
          color="green"
          loading={isLoading}
        />
        <StatCard
          label="Avg Session Length"
          value={formatTime(summary?.avg_session_minutes ?? 0)}
          icon={TrendingUp}
          color="amber"
          loading={isLoading}
        />
      </div>

      {/* 30-day stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Active Users (30d)"
          value={summary?.total_active_users_30d ?? 0}
          icon={Users}
          color="purple"
          loading={isLoading}
          percent={{ value: pct(summary?.total_active_users_30d, summary?.total_users), label: 'of total users' }}
        />
        <StatCard
          label="Total Time (30d)"
          value={formatTime(summary?.total_time_minutes_30d ?? 0)}
          icon={Clock}
          color="blue"
          loading={isLoading}
        />
        <StatCard
          label="Sessions (30d)"
          value={summary?.total_sessions_30d ?? 0}
          icon={Activity}
          color="green"
          loading={isLoading}
        />
        <StatCard
          label="Avg Daily Active Users"
          value={summary?.avg_daily_active_users ?? 0}
          icon={Calendar}
          color="amber"
          loading={isLoading}
        />
      </div>

      {/* Activity trend — daily actives and minutes, one chart each, plus
          how much of the base is active and how long a session runs. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <TrendAreaCard
            title={`Daily active users (${daysFilter}d)`}
            hint="Members with at least one session that day."
            rows={trendRows}
            series={[{ key: 'active_users', label: 'Active users', color: SERIES_COLORS[0] }]}
            loading={isLoading}
          />
        </div>
        <DonutChartCard
          title="Active in the last 30 days"
          hint="Members with a session in the last 30 days, against everyone else."
          slices={[
            { label: 'Active', value: summary?.total_active_users_30d ?? 0, color: SERIES_COLORS[0] },
            { label: 'Inactive', value: Math.max(0, (summary?.total_users ?? 0) - (summary?.total_active_users_30d ?? 0)), color: SERIES_COLORS[6] },
          ]}
          centerLabel="members"
          total={summary?.total_users ?? 0}
          loading={isLoading}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <StackedBarsCard
          title={`Time in the app per week (${daysFilter}d)`}
          hint="Minutes all members spent in Hockia, summed per Monday-start week."
          rows={weeklyMinutes}
          series={[{ key: 'total_minutes', label: 'Minutes', color: SERIES_COLORS[1] }]}
          loading={isLoading}
        />
        <TrendAreaCard
          title={`Sessions per day (${daysFilter}d)`}
          hint="App opens that lasted long enough to count as a session."
          rows={trendRows}
          series={[{ key: 'total_sessions', label: 'Sessions', color: SERIES_COLORS[2] }]}
          loading={isLoading}
        />
      </div>

      {/* Filters */}
      <div className="flex items-center gap-4 bg-white p-4 rounded-xl border border-gray-200">
        <label className="text-sm text-gray-600">Time period:</label>
        <select
          id="engagement-period-filter"
          aria-label="Filter engagement by time period"
          value={daysFilter}
          onChange={(e) => {
            setDaysFilter(Number(e.target.value) as DaysFilter)
            setPage(1)
          }}
          className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
        >
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
      </div>

      {/* User Engagement Table */}
      <div className="bg-white rounded-xl border border-gray-200">
        <div className="p-4 border-b border-gray-200">
          <h2 className="text-lg font-semibold text-gray-900">Per-User Engagement</h2>
          <p className="text-sm text-gray-500">
            {totalCount.toLocaleString()} users in the selected period
          </p>
        </div>
        
        <DataTable
          data={users}
          columns={columns}
          keyField="user_id"
          loading={isLoading}
          emptyMessage="No engagement data found for this period"
        />
        
        {/* Pagination */}
        {totalCount > PAGE_SIZE && (
          <div className="flex items-center justify-between p-4 border-t border-gray-200">
            <div className="text-sm text-gray-500">
              Showing {((page - 1) * PAGE_SIZE) + 1} - {Math.min(page * PAGE_SIZE, totalCount)} of {totalCount}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1 || isLoading}
                className="px-3 py-1 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <span className="text-sm text-gray-600">Page {page}</span>
              <button
                onClick={() => setPage(p => p + 1)}
                disabled={page * PAGE_SIZE >= totalCount || isLoading}
                className="px-3 py-1 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Note about tracking */}
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
        <h3 className="text-sm font-medium text-blue-900 mb-1">How is engagement tracked?</h3>
        <p className="text-sm text-blue-700">
          Engagement is measured via heartbeat pings sent every 30 seconds while the browser tab is 
          active and the user is not idle. Time tracking pauses when the tab is hidden or after 
          2 minutes of inactivity. This provides an accurate measure of actual time spent using the platform.
        </p>
      </div>
    </div>
  )
}
