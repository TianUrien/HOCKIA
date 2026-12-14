import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { ApplicationOutcomesCard } from '@/features/admin/components/ApplicationOutcomesCard'

describe('ApplicationOutcomesCard', () => {
  it('lists every outcome with its count and share, plus the reply summary', () => {
    render(
      <ApplicationOutcomesCard
        rows={[
          { status: 'shortlisted', count: 10 },
          { status: 'rejected', count: 20 },
          { status: 'no_response', count: 50 },
          { status: 'pending', count: 20 },
        ]}
      />,
    )
    const legend = screen.getByTestId('donut-legend')
    expect(within(legend).getByText('Fit (top pick)')).toBeInTheDocument()
    expect(within(legend).getByText('No reply (expired)')).toBeInTheDocument()
    expect(within(legend).getByText('50%')).toBeInTheDocument()
    const summary = screen.getByTestId('application-outcomes-summary')
    expect(summary).toHaveTextContent('Club replied 30%')
    expect(summary).toHaveTextContent('Expired without reply 50%')
  })

  it('shows an error note instead of the summary when the load failed', () => {
    render(<ApplicationOutcomesCard rows={[]} error="boom" />)
    expect(screen.getByText('Could not load the breakdown')).toBeInTheDocument()
    expect(screen.queryByTestId('application-outcomes-summary')).toBeNull()
  })
})
