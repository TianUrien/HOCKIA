import { GroupBars } from './charts/Bars'
import { HOCKIA_PRIMARY } from '@/lib/brandTokens'

interface TemplateBreakdown {
  template_key: string
  name: string
  sent: number
  delivered: number
  opened: number
  clicked: number
  open_rate: number
  click_rate: number
}

interface EmailTemplateBreakdownChartProps {
  data: TemplateBreakdown[]
  loading?: boolean
}

export function EmailTemplateBreakdownChart({ data, loading }: EmailTemplateBreakdownChartProps) {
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
        <h3 className="text-sm font-semibold text-gray-700 mb-4">Per-Template Breakdown</h3>
        <div className="h-[300px] flex items-center justify-center">
          <p className="text-sm text-gray-400">No template data yet</p>
        </div>
      </div>
    )
  }

  const formatted = data.map(d => ({
    ...d,
    label: d.name.replace(' Notification', '').replace(' Request', ''),
  }))

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <h3 className="text-sm font-semibold text-gray-700 mb-4">Per-Template Breakdown</h3>
      <GroupBars rows={formatted} series={[
        { key: 'sent', label: 'Sent', color: HOCKIA_PRIMARY },
        { key: 'opened', label: 'Opened', color: '#3b82f6' },
        { key: 'clicked', label: 'Clicked', color: '#10b981' },
      ]} />
    </div>
  )
}
