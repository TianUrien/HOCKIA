/**
 * Member forms on a phone: an empty date field says what to do, and the career
 * form ends in its own Save bar with no tab bar under it.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({ select: vi.fn(() => ({ order: vi.fn(() => Promise.resolve({ data: [], error: null })) })) })),
    rpc: vi.fn(() => Promise.resolve({ data: [], error: null })),
    auth: {
      getSession: vi.fn(() => Promise.resolve({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
  AUTH_STORAGE_KEY: 'hockia-auth',
  SUPABASE_URL: 'https://test.supabase.local',
  SUPABASE_ANON_KEY: 'test-anon-key',
}))

import { DateInput } from '@/components/ui/DateInput'
import CareerEntryScreen from '@/components/profile/mobile/CareerEntryScreen'
import UmpireAppointmentEditor from '@/components/UmpireAppointmentEditor'
import { tabBarHidden, useNavChrome } from '@/lib/navChrome'
import { useAuthStore } from '@/lib/auth'

function Field({ type }: { type?: 'date' | 'month' }) {
  const [value, setValue] = useState('')
  return (
    <>
      <label htmlFor="f">From</label>
      <DateInput id="f" type={type} value={value} onChange={(e) => setValue(e.target.value)} />
    </>
  )
}

describe('DateInput', () => {
  it('says "Choose date" while empty, for the eye only, and stops once there is a value', () => {
    render(<Field />)
    const hint = screen.getByTestId('date-hint')
    expect(hint.textContent).toBe('Choose date')
    expect(hint.getAttribute('aria-hidden')).toBe('true')
    const field = screen.getByLabelText('From')
    expect(field.getAttribute('type')).toBe('date')
    fireEvent.change(field, { target: { value: '2026-12-16' } })
    expect(screen.queryByTestId('date-hint')).toBeNull()
    expect((field as HTMLInputElement).value).toBe('2026-12-16')
  })

  it('a month field says "Choose month"', () => {
    render(<Field type="month" />)
    expect(screen.getByTestId('date-hint').textContent).toBe('Choose month')
  })
})

describe('career entry', () => {
  beforeEach(() => useNavChrome.setState({ hideTabBar: 0 }))

  it('hides the tab bar while open, and gives it back on close', () => {
    const { unmount } = render(<MemoryRouter><CareerEntryScreen entry={null} nextDisplayOrder={1} onClose={vi.fn()} /></MemoryRouter>)
    expect(tabBarHidden(useNavChrome.getState())).toBe(true)
    expect(screen.getByTestId('career-entry-save').parentElement!.className).toContain('bottom-[var(--app-keyboard-inset,0px)]')
    unmount()
    expect(tabBarHidden(useNavChrome.getState())).toBe(false)
  })

  it('an error goes away as soon as its field is valid, without another save', () => {
    useAuthStore.setState({ user: { id: 'u1' } as never })
    render(<MemoryRouter><CareerEntryScreen entry={null} nextDisplayOrder={1} onClose={vi.fn()} /></MemoryRouter>)
    fireEvent.click(screen.getAllByTestId('career-entry-type')[2]) // not a club: a plain title field
    fireEvent.click(screen.getByTestId('career-entry-save'))
    expect(screen.getByText('Give this entry a title.')).toBeTruthy()
    expect(screen.getByText('Add the month it started.')).toBeTruthy()
    expect(screen.getByText('Add the month it ended, or turn on “I’m still here”.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/title/i, { selector: 'input' }), { target: { value: 'Hockey Masters' } })
    expect(screen.queryByText('Give this entry a title.')).toBeNull()
    fireEvent.change(document.getElementById('career-entry-from')!, { target: { value: '2024-03' } })
    expect(screen.queryByText('Add the month it started.')).toBeNull()
    // Still missing, still shown.
    expect(screen.getByText('Add the month it ended, or turn on “I’m still here”.')).toBeTruthy()
  })
})

describe('umpire appointment', () => {
  it('keeps its title outside the part that scrolls', () => {
    render(<UmpireAppointmentEditor isOpen appointment={null} onClose={vi.fn()} onSave={vi.fn()} />)
    const dialog = screen.getByRole('dialog')
    const title = screen.getByRole('heading', { level: 2 })
    expect(dialog.getAttribute('aria-labelledby')).toBe(title.id)
    expect(screen.getByLabelText('Start date').getAttribute('type')).toBe('date')
    const scroller = dialog.querySelector('.overflow-y-auto')!
    expect(scroller.contains(title)).toBe(false)
    expect(scroller.contains(screen.getAllByTestId('date-hint')[0])).toBe(true)
  })
})
