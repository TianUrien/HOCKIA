/**
 * AdminHockiaAiFeedback: the page shows the totals, the reasons and the rows,
 * and the filters ask the RPC for the right slice.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { getSpy } = vi.hoisted(() => ({ getSpy: vi.fn() }))

vi.mock('@/features/admin/api/adminApi', () => ({ getHockiaAiFeedback: getSpy }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/roleColors', () => ({ getRoleBadgeClasses: () => 'role-badge' }))
vi.mock('recharts', () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return { ResponsiveContainer: Stub, BarChart: Stub, Bar: Stub, XAxis: Stub, YAxis: Stub, CartesianGrid: Stub, Tooltip: Stub, Legend: Stub }
})

import { AdminHockiaAiFeedback } from '@/features/admin/pages/AdminHockiaAiFeedback'

const report = {
  days: 30,
  summary: { total: 20, up: 15, down: 5, members: 9, with_comment: 2, answered: 400 },
  by_reason: [{ reason: 'wrong', count: 3 }, { reason: 'none', count: 2 }],
  by_kind: [{ kind: 'results', up: 10, down: 4 }, { kind: 'text', up: 5, down: 1 }],
  by_role: [{ role: 'player', up: 12, down: 3 }, { role: 'club', up: 3, down: 2 }],
  daily: [{ day: '2026-12-01', up: 8, down: 2 }],
  rows: [{
    id: 'f1', rating: 'down', reason: 'wrong', comment: 'They play outfield', question: 'Find me a goalkeeper',
    answer: 'Here are three goalkeepers.', answer_kind: 'results', language: 'en',
    created_at: '2026-12-01T10:00:00Z', user_id: 'u1', member_name: 'Test Member', member_role: 'club',
  }],
  rows_total: 1, limit: 25, offset: 0, rating_filter: null,
}

describe('AdminHockiaAiFeedback', () => {
  beforeEach(() => {
    cleanup()
    getSpy.mockReset().mockResolvedValue(report)
  })

  it('shows the helpful share, the rated share and the reasons', async () => {
    render(<AdminHockiaAiFeedback />)
    expect(await screen.findByText('75%')).toBeInTheDocument()
    expect(screen.getByText(/of 400 answers/)).toBeInTheDocument()
    expect(screen.getByTestId('hockia-ai-feedback-reasons')).toHaveTextContent('Wrong information')
    expect(screen.getByTestId('hockia-ai-feedback-reasons')).toHaveTextContent('3 (60%)')
    expect(getSpy).toHaveBeenCalledWith({ days: 30, rating: null, limit: 25, offset: 0 })
  })

  it('dates a row by its UTC day, the same day the chart counts it on', async () => {
    // 01:30 UTC is still the evening before in the Americas; the chart counts it on 3 Dec.
    getSpy.mockResolvedValue({ ...report, rows: [{ ...report.rows[0], created_at: '2026-12-03T01:30:00Z' }] })
    render(<AdminHockiaAiFeedback />)
    expect(await screen.findByTestId('hockia-ai-feedback-row')).toHaveTextContent('03/12/2026')
    expect(screen.getByText(/Days are counted in UTC/)).toBeInTheDocument()
  })

  it('opens a row to show the question and the answer', async () => {
    render(<AdminHockiaAiFeedback />)
    const row = await screen.findByTestId('hockia-ai-feedback-row')
    expect(row).toHaveTextContent('Test Member')
    expect(row).toHaveTextContent('They play outfield')
    expect(screen.queryByText('Here are three goalkeepers.')).toBeNull()
    await userEvent.click(row.querySelector('button')!)
    expect(screen.getByText('Here are three goalkeepers.')).toBeInTheDocument()
  })

  it('asks for the chosen rating and window', async () => {
    render(<AdminHockiaAiFeedback />)
    await screen.findByText('75%')
    await userEvent.click(screen.getByRole('button', { name: 'Not helpful' }))
    await waitFor(() => expect(getSpy).toHaveBeenLastCalledWith({ days: 30, rating: 'down', limit: 25, offset: 0 }))
    await userEvent.selectOptions(screen.getByLabelText('Time window'), '7')
    await waitFor(() => expect(getSpy).toHaveBeenLastCalledWith({ days: 7, rating: 'down', limit: 25, offset: 0 }))
  })

  it('says there are no ratings yet instead of showing 0%', async () => {
    getSpy.mockResolvedValue({ ...report, summary: { total: 0, up: 0, down: 0, members: 0, with_comment: 0, answered: 12 }, by_reason: [], by_kind: [], by_role: [], daily: [], rows: [], rows_total: 0 })
    render(<AdminHockiaAiFeedback />)
    expect(await screen.findByText('No ratings yet')).toBeInTheDocument()
    expect(screen.getByText('No ratings match this filter.')).toBeInTheDocument()
  })

  it('shows the error when the RPC fails', async () => {
    getSpy.mockRejectedValue(new Error('Unauthorized'))
    render(<AdminHockiaAiFeedback />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unauthorized')
  })
})
