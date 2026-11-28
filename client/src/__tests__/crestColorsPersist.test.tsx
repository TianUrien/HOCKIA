import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { CREST_PALETTE_VERSION } from '@/lib/crestPalette'

const extract = vi.hoisted(() => vi.fn())

vi.mock('@/lib/crestColor', () => ({ extractCrestColors: extract }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel: (s: { user: null }) => unknown) => sel({ user: null }) }))
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) },
}))

const CREST = 'https://x.supabase.co/storage/v1/object/public/avatars/club/crest.png'
const PALETTE = { v: CREST_PALETTE_VERSION, source: 'auto', primary: '#aa0000', secondary: '#0000aa', stops: ['#ff0000', '#aa0000', '#550000'], glow: '#0000aa' }

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
}

describe('crest colours computed on the phone persist across launches (2026-11-28)', () => {
  beforeEach(() => {
    localStorage.clear()
    extract.mockReset()
    vi.resetModules()
  })

  it('computes once, then a new launch reads it without computing again', async () => {
    extract.mockResolvedValue({ color: '#aa0000', palette: PALETTE })
    const first = await import('@/hooks/useClubCrestColors')
    const a = renderHook(() => first.useClubCrestPalettes([{ id: 'c1', avatar_url: CREST }]), { wrapper })
    await waitFor(() => expect(a.result.current.get('c1')?.primary).toBe('#aa0000'))
    expect(extract).toHaveBeenCalledTimes(1)

    vi.resetModules()
    const second = await import('@/hooks/useClubCrestColors')
    const b = renderHook(() => second.useClubCrestPalettes([{ id: 'c1', avatar_url: CREST }]), { wrapper })
    expect(b.result.current.get('c1')?.primary).toBe('#aa0000')
    expect(extract).toHaveBeenCalledTimes(1)
  })

  it('ignores saved palettes from an older extractor version', async () => {
    localStorage.setItem('hockia-crest-colors-v1', JSON.stringify([[CREST, { color: '#aa0000', palette: { ...PALETTE, v: 1 } }]]))
    extract.mockResolvedValue(null)
    const mod = await import('@/hooks/useClubCrestColors')
    const r = renderHook(() => mod.useClubCrestPalettes([{ id: 'c1', avatar_url: CREST }]), { wrapper })
    expect(r.result.current.get('c1')).toBeNull()
  })
})
