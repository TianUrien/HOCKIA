/**
 * AdminAccountDeletions: the page shows how many accounts were deleted, the
 * reasons members gave and one anonymous row per deletion.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { getSpy } = vi.hoisted(() => ({ getSpy: vi.fn() }))

vi.mock('@/features/admin/api/adminApi', () => ({ getAccountDeletions: getSpy }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/roleColors', () => ({ getRoleBadgeClasses: () => 'role-badge' }))

import { AdminAccountDeletions } from '@/features/admin/pages/AdminAccountDeletions'

const report = {
  days: 90,
  summary: { total: 4, with_reason: 3, with_comment: 1, median_account_age_days: 11 },
  by_reason: [{ reason: 'not_enough_activity', count: 2 }, { reason: 'bad_experience', count: 1 }, { reason: 'none', count: 1 }],
  by_role: [{ role: 'player', count: 3 }, { role: 'coach', count: 1 }],
  rows: [
    { id: 'd1', reason: 'bad_experience', comment: 'Someone kept messaging me', role: 'player', country: 'India', account_age_days: 11, is_test_account: false, created_at: '2026-12-04T16:52:00Z' },
    { id: 'd2', reason: null, comment: null, role: null, country: null, account_age_days: 0, is_test_account: false, created_at: '2026-12-05T10:00:00Z' },
  ],
  limit: 25,
  offset: 0,
}

describe('AdminAccountDeletions', () => {
  beforeEach(() => {
    cleanup()
    getSpy.mockReset().mockResolvedValue(report)
  })

  it('shows the totals and the reasons', async () => {
    render(<AdminAccountDeletions />)
    expect((await screen.findAllByText('11 days')).length).toBeGreaterThan(0)
    expect(screen.getByText(/of deletions/)).toBeInTheDocument()
    expect(screen.getByTestId('deletions-by-reason')).toHaveTextContent('Not enough activity near them')
    expect(screen.getByTestId('deletions-by-reason')).toHaveTextContent('No reason given')
    expect(getSpy).toHaveBeenCalledWith({ days: 90, limit: 25, offset: 0 })
  })

  it('lists each deletion without a name, with reason, note, country and account age', async () => {
    render(<AdminAccountDeletions />)
    const rows = await screen.findAllByTestId('deletion-row')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Bad experience with another member')
    expect(rows[0]).toHaveTextContent('Someone kept messaging me')
    expect(rows[0]).toHaveTextContent('India')
    expect(rows[1]).toHaveTextContent('No reason given')
    expect(rows[1]).toHaveTextContent('Same day')
  })

  it('asks for another window when the filter changes', async () => {
    render(<AdminAccountDeletions />)
    await screen.findAllByTestId('deletion-row')
    await userEvent.selectOptions(screen.getByLabelText('Time window'), '365')
    expect(getSpy).toHaveBeenLastCalledWith({ days: 365, limit: 25, offset: 0 })
  })

  it('says so when nothing was deleted', async () => {
    getSpy.mockResolvedValue({ ...report, summary: { total: 0, with_reason: 0, with_comment: 0, median_account_age_days: null }, by_reason: [], by_role: [], rows: [] })
    render(<AdminAccountDeletions />)
    expect(await screen.findByText('No deletions yet')).toBeInTheDocument()
  })
})
