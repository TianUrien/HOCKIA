/**
 * Phone profile sub-screens:
 *  1. Passports and Open to play leave the top safe area to their sticky
 *     header; adding it on the root too left an empty band under the clock.
 *  2. Career starts from the entries the profile already loaded and refreshes
 *     quietly, placeholders only when nothing is loaded, never another
 *     profile's entries.
 */
import type { ReactElement, ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render as rtlRender, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Result = { data: unknown; error: unknown; count?: number }
const db = vi.hoisted(() => ({
  /** Full-timeline reads, answered by hand. */
  reads: [] as { profileId: string; resolve: (r: { data: unknown; error: unknown }) => void }[],
  /** What the profile's own (limited) career read returns, per profile. */
  preview: {} as Record<string, { data: unknown; error: unknown }>,
}))

vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    let id = ''
    let limited = false
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'in', 'order']) q[m] = () => q
    q.eq = (_c: string, v: string) => { id = v; return q }
    q.limit = () => { limited = true; return q }
    q.then = (ok: (r: Result) => unknown, no: (e: unknown) => unknown) => {
      const p: Promise<Result> = table !== 'career_history'
        ? Promise.resolve({ data: [], error: null, count: 0 })
        : limited
          ? Promise.resolve(db.preview[id] ?? { data: [], error: null })
          : new Promise((resolve) => { db.reads.push({ profileId: id, resolve }) })
      return p.then(ok, no)
    }
    return q
  }
  return { supabase: { from, rpc: () => Promise.resolve({ data: null, error: null }) } }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), debug: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/auth', () => {
  const state = { user: { id: 'u1' }, profile: { id: 'u1', role: 'player', position: null, nationality_country_id: null, nationality2_country_id: null }, refreshProfile: vi.fn() }
  return { useAuthStore: (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state) }
})
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], getCountryById: () => undefined }), isEuCountryCode: () => false }))
vi.mock('@/hooks/usePlayerLeague', () => ({ usePlayerLeague: () => ({ league: null, loading: false }) }))
vi.mock('@/hooks/useOpenToPlay', () => ({ useOpenToPlay: () => ({ canToggle: true, canToggleLoading: false, needsDob: false, openToPlay: false, availableFrom: null, availabilityDuration: null, confirmedAt: null, save: vi.fn() }) }))
vi.mock('@/components/profile/mobile/CareerEntryScreen', () => ({
  default: ({ onClose }: { onClose: (changed: boolean) => void }) => <button type="button" onClick={() => onClose(true)}>save entry</button>,
}))

import CareerScreen from '@/components/profile/mobile/CareerScreen'
import OpenToPlayScreen from '@/components/profile/mobile/OpenToPlayScreen'
import PassportsPermitsScreen from '@/components/profile/mobile/PassportsPermitsScreen'
import { clearProfileScrollCache, peekCareerRows, useProfileScrollData } from '@/hooks/useProfileScrollData'

const render = (ui: ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return rtlRender(ui, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider> })
}

const row = (id: string, club: string) => ({
  id, club_name: club, entry_type: 'club', position_role: null, division_league: null, location_city: null, location_country: null,
  start_date: '2024-01-01', end_date: null, years: null, highlights: [`${club} cup`], represented_country_id: null, represented_level: null,
  signed_via_hockia: false, display_order: 1, world_club: null,
})
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(`e${i}`, `Club ${i}`))

/** Open the profile, as the member does before tapping Career. */
async function visitProfile(id: string, preview: { data: unknown; error: unknown }) {
  db.preview[id] = preview
  const { result, unmount } = renderHook(() => useProfileScrollData(id))
  await waitFor(() => expect(result.current.loading).toBe(false))
  unmount()
}
const career = (id: string, mode: 'own' | 'public' = 'public') => <CareerScreen profileId={id} mode={mode} onBack={vi.fn()} />
const answer = async (i: number, data: unknown, error: unknown = null) => {
  await waitFor(() => expect(db.reads.length).toBeGreaterThan(i))
  await act(async () => { db.reads[i].resolve({ data, error }) })
}
const placeholders = () => document.querySelector('[aria-busy="true"]')

beforeEach(() => {
  db.reads = []
  db.preview = {}
  for (const id of ['p1', 'p2']) clearProfileScrollCache(id)
})

describe('top safe area', () => {
  it.each([
    ['passports-permits-screen', <PassportsPermitsScreen key="p" onDone={vi.fn()} />],
    ['open-to-play-screen', <OpenToPlayScreen key="o" onDone={vi.fn()} onAdd={vi.fn()} />],
  ])('%s: only the sticky header adds it', async (testId, element) => {
    render(element)
    const root = await screen.findByTestId(testId)
    expect(root.className).not.toContain('safe-area-inset-top')
    const padded = root.querySelectorAll('[class*="safe-area-inset-top"]')
    expect(padded).toHaveLength(1)
    expect(padded[0].className).toContain('sticky')
  })
})

describe('Career starts from the profile’s entries', () => {
  it.each(['own', 'public'] as const)('%s: shows them at once with highlights, then the full list', async (mode) => {
    await visitProfile('p1', { data: rows(4), error: null })
    render(career('p1', mode))
    expect(placeholders()).toBeNull()
    expect(screen.getByText('Club 0')).toBeTruthy()
    expect(screen.getByText(/Club 0 cup/)).toBeTruthy()
    // The preview stops at 4: no total until the full read answers.
    expect(screen.queryByText(/newest first/)).toBeNull()
    await answer(0, rows(6))
    expect(screen.getByText('Club 5')).toBeTruthy()
    expect(screen.getByText('6 entries, newest first')).toBeTruthy()
  })

  it('a preview that was not cut already knows its total', async () => {
    await visitProfile('p1', { data: rows(2), error: null })
    render(career('p1'))
    expect(screen.getByText('2 entries, newest first')).toBeTruthy()
  })

  it('keeps the placeholders when nothing is loaded, or the profile read failed', async () => {
    await visitProfile('p1', { data: null, error: { message: 'x' } })
    expect(peekCareerRows('p1')).toBeNull()
    render(career('p1'))
    expect(placeholders()).toBeTruthy()
    await answer(0, [])
    expect(screen.getByText('No career entries to show')).toBeTruthy()
  })

  it('never shows another profile’s entries, even from a late answer', async () => {
    await visitProfile('p1', { data: [row('a', 'First HC')], error: null })
    const view = render(career('p1'))
    expect(screen.getByText('First HC')).toBeTruthy()
    view.rerender(career('p2'))
    expect(screen.queryByText('First HC')).toBeNull()
    expect(placeholders()).toBeTruthy()
    await waitFor(() => expect(db.reads.map((r) => r.profileId)).toEqual(['p1', 'p2']))
    await answer(0, [row('a', 'First HC')])
    expect(screen.queryByText('First HC')).toBeNull()
    await answer(1, [row('b', 'Second HC')])
    expect(screen.getByText('Second HC')).toBeTruthy()
  })

  it('refreshes quietly after an edit and drops the profile’s old copy', async () => {
    await visitProfile('p1', { data: [row('a', 'Old name')], error: null })
    render(career('p1', 'own'))
    await answer(0, [row('a', 'Old name')])
    fireEvent.click(screen.getByText('Old name'))
    fireEvent.click(screen.getByText('save entry'))
    expect(placeholders()).toBeNull()
    expect(peekCareerRows('p1')).toBeNull()
    await waitFor(() => expect(db.reads).toHaveLength(2))
    await answer(1, [row('a', 'New name')])
    expect(screen.getByText('New name')).toBeTruthy()
    expect(screen.queryByText('Old name')).toBeNull()
  })

  it('a failed refresh keeps the entries and says so; with none it shows the error', async () => {
    await visitProfile('p1', { data: [row('a', 'First HC')], error: null })
    const view = render(career('p1'))
    await answer(0, null, { message: 'x' })
    expect(screen.getByText('First HC')).toBeTruthy()
    expect(screen.getByText(/may be out of date/)).toBeTruthy()
    view.rerender(career('p2'))
    await answer(1, null, { message: 'x' })
    expect(screen.getByText(/could not be loaded/)).toBeTruthy()
  })
})
