import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The red number on Seguridad follows each decision, without a page change. */
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
vi.mock('@/lib/sentryHelpers', () => ({ reportSupabaseError: vi.fn() }))

import { AdminLayout } from '@/features/admin/components/AdminLayout'
import { actOnReport, clearTodayCache } from '@/features/admin/api/portalApi'

const today = (n: number) => ({ data: { attention: { reports_pending: n } }, error: null })
const show = async () => { await act(async () => { render(<MemoryRouter initialEntries={['/admin/reports']}><AdminLayout /></MemoryRouter>) }) }
const badge = (n: number) => screen.queryAllByText(String(n)).length > 0

describe('the number of reports in the menu', () => {
  beforeEach(() => { rpc.mockReset(); clearTodayCache() })

  it('goes down as soon as a report is decided', async () => {
    let pending = 3
    rpc.mockImplementation((fn: string) => {
      if (fn === 'admin_act_on_report') { pending -= 1; return Promise.resolve({ data: { ok: true }, error: null }) }
      return Promise.resolve(today(pending))
    })
    await show()
    expect(badge(3)).toBe(true)
    await act(async () => { await actOnReport('r1', 'dismiss' as never, 'Prueba') })
    expect(badge(2)).toBe(true)
    expect(badge(3)).toBe(false)
  })

  it('ignores an older answer that arrives after the new one', async () => {
    let old!: (v: unknown) => void
    rpc.mockReturnValueOnce(new Promise((resolve) => { old = resolve })).mockResolvedValue(today(2))
    await show()
    await act(async () => { clearTodayCache() })
    await act(async () => { old(today(3)) })
    expect(badge(2)).toBe(true)
    expect(badge(3)).toBe(false)
  })
})
