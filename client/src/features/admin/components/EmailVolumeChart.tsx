import { TimeBars } from './charts/Bars'
import { HOCKIA_PRIMARY } from '@/lib/brandTokens'

interface DailyTrend {
  date: string
  sent: number
  delivered: number
  opened: number
  clicked: number
  bounced: number
}

interface EmailVolumeChartProps {
  data: DailyTrend[]
  loading?: boolean
}

export function EmailVolumeChart({ data, loading }: EmailVolumeChartProps) {
  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="h-[300px] flex items-center justify-center">
          <div className="animate-pulse text-gray-400 text-sm">Loading chart...</div>
        </div>
      </div>
    )
  }

  if (!data || data.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h3 className="text-sm font-semibold text-gray-700 mb-4">Email Volume</h3>
        <div className="h-[300px] flex items-center justify-center">
          <p className="text-sm text-gray-400">No send data yet</p>
        </div>
      </div>
    )
  }

  const formatted = data.map(d => ({
    ...d,
    label: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  }))

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <h3 className="text-sm font-semibold text-gray-700 mb-4">Email Volume</h3>
      <TimeBars title="Email Volume" rows={formatted} series={[
        { key: 'sent', label: 'Sent', color: HOCKIA_PRIMARY },
        { key: 'delivered', label: 'Delivered', color: '#10b981' },
        { key: 'opened', label: 'Opened', color: '#3b82f6' },
      ]} />
    </div>
  )
}
