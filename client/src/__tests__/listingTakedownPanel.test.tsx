import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import { ListingTakedownPanel } from '@/features/admin/components/ListingTakedownPanel'

const live = { taken_down: false }
const down = {
  taken_down: true, taken_down_at: '2026-12-23T10:00:00Z', takedown_id: 'td-1', was_status: 'open',
  notified_publisher: false, restorable: true,
}

function answer(map: Record<string, unknown[]>) {
  rpc.mockImplementation((fn: string) => {
    const queue = map[fn]
    const data = queue && queue.length > 1 ? queue.shift() : queue?.[0]
    return Promise.resolve({ data, error: null })
  })
}

describe('ListingTakedownPanel', () => {
  beforeEach(() => rpc.mockReset())

  it('asks for a reason before the takedown can be confirmed, with nothing preselected', async () => {
    answer({ admin_listing_takedown_state: [live] })
    render(<ListingTakedownPanel opportunityId="opp-1" />)
    fireEvent.click(await screen.findByTestId('listing-takedown-open'))
    expect(screen.getByTestId('listing-takedown-confirm')).toBeDisabled()
    expect(screen.getByTestId('listing-takedown-notify')).not.toBeChecked()
    fireEvent.change(screen.getByTestId('listing-takedown-reason'), { target: { value: '   ' } })
    expect(screen.getByTestId('listing-takedown-confirm')).toBeDisabled()
    fireEvent.change(screen.getByTestId('listing-takedown-reason'), { target: { value: 'Fake club' } })
    expect(screen.getByTestId('listing-takedown-confirm')).toBeEnabled()
  })

  it('takes the whole listing down with the reason, and tells the publisher only when ticked', async () => {
    answer({
      admin_listing_takedown_state: [live, down],
      admin_takedown_content: [{ success: true, taken_down: true, takedown_id: 'td-1', reports_resolved: 2 }],
    })
    const onChanged = vi.fn()
    render(<ListingTakedownPanel opportunityId="opp-1" onChanged={onChanged} />)
    fireEvent.click(await screen.findByTestId('listing-takedown-open'))
    fireEvent.change(screen.getByTestId('listing-takedown-reason'), { target: { value: ' Fake club ' } })
    fireEvent.click(screen.getByTestId('listing-takedown-confirm'))
    await screen.findByTestId('listing-takedown-undo')
    expect(rpc).toHaveBeenCalledWith('admin_takedown_content', {
      p_content_type: 'opportunity_listing', p_content_id: 'opp-1', p_report_id: null,
      p_admin_note: 'Fake club', p_notify_author: false, p_author_message: null,
    })
    expect(screen.getByText(/The publisher was not told/)).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('says so when nothing was taken down, and keeps the form', async () => {
    answer({
      admin_listing_takedown_state: [live],
      admin_takedown_content: [{ success: true, taken_down: false, takedown_id: null, reports_resolved: 0 }],
    })
    render(<ListingTakedownPanel opportunityId="opp-1" />)
    fireEvent.click(await screen.findByTestId('listing-takedown-open'))
    fireEvent.change(screen.getByTestId('listing-takedown-reason'), { target: { value: 'Fake club' } })
    fireEvent.click(screen.getByTestId('listing-takedown-confirm'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was taken down')
    expect(screen.getByTestId('listing-takedown-reason')).toBeInTheDocument()
  })

  it('undo gives the role back as closed and says only the publisher can reopen it', async () => {
    answer({
      admin_listing_takedown_state: [down, live],
      admin_restore_content: [{ success: true, was_open: true, told_publisher: true }],
    })
    render(<ListingTakedownPanel opportunityId="opp-1" />)
    fireEvent.click(await screen.findByTestId('listing-takedown-undo'))
    const note = await screen.findByTestId('listing-takedown-undone')
    expect(note).toHaveTextContent('back with its publisher as a closed role')
    expect(note).toHaveTextContent('only they can reopen it')
    expect(note).toHaveTextContent('They were told')
    expect(rpc).toHaveBeenCalledWith('admin_restore_content', { p_takedown_id: 'td-1', p_notify_publisher: true })
  })

  it('telling the publisher needs the words they will read, kept apart from the internal reason', async () => {
    answer({
      admin_listing_takedown_state: [live, down],
      admin_takedown_content: [{ success: true, taken_down: true, takedown_id: 'td-1', reports_resolved: 0 }],
    })
    render(<ListingTakedownPanel opportunityId="opp-1" />)
    fireEvent.click(await screen.findByTestId('listing-takedown-open'))
    fireEvent.change(screen.getByTestId('listing-takedown-reason'), { target: { value: 'Reported by three players' } })
    fireEvent.click(screen.getByTestId('listing-takedown-notify'))
    expect(screen.getByTestId('listing-takedown-confirm')).toBeDisabled()
    fireEvent.change(screen.getByTestId('listing-takedown-publisher-reason'), { target: { value: 'It asks players to pay a fee' } })
    fireEvent.click(screen.getByTestId('listing-takedown-confirm'))
    await screen.findByTestId('listing-takedown-undo')
    expect(rpc).toHaveBeenCalledWith('admin_takedown_content', {
      p_content_type: 'opportunity_listing', p_content_id: 'opp-1', p_report_id: null,
      p_admin_note: 'Reported by three players', p_notify_author: true, p_author_message: 'It asks players to pay a fee',
    })
  })

  it('undo can be silent when the admin unticks the box', async () => {
    answer({ admin_listing_takedown_state: [down, live], admin_restore_content: [{ success: true, was_open: true, told_publisher: false }] })
    render(<ListingTakedownPanel opportunityId="opp-1" />)
    fireEvent.click(await screen.findByTestId('listing-takedown-undo-notify'))
    fireEvent.click(screen.getByTestId('listing-takedown-undo'))
    expect(await screen.findByTestId('listing-takedown-undone')).toHaveTextContent('They were not told')
    expect(rpc).toHaveBeenCalledWith('admin_restore_content', { p_takedown_id: 'td-1', p_notify_publisher: false })
  })

  it('past 30 days there is no undo button', async () => {
    answer({ admin_listing_takedown_state: [{ ...down, restorable: false }] })
    render(<ListingTakedownPanel opportunityId="opp-1" />)
    await waitFor(() => expect(screen.getByText('Undo is possible for 30 days.')).toBeInTheDocument())
    expect(screen.queryByTestId('listing-takedown-undo')).toBeNull()
  })
})
