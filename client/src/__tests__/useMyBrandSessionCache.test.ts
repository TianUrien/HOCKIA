import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

const rpc = vi.hoisted(() => vi.fn())
const auth = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, profile: { role: 'brand' } }))

vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => auth }))
vi.mock('@/i18n/ns/brands', () => ({ tBrands: (k: string) => k }))

describe('useMyBrand keeps the last brand for the session (2026-11-28)', () => {
  beforeEach(() => {
    rpc.mockReset()
    auth.user = { id: 'u1' }
    vi.resetModules()
  })

  it('a second mount shows the brand at once and refreshes behind it', async () => {
    rpc.mockResolvedValue({ data: { id: 'b1', name: 'Brand' }, error: null })
    const { useMyBrand } = await import('@/hooks/useMyBrand')

    const first = renderHook(() => useMyBrand())
    expect(first.result.current.isLoading).toBe(true)
    await waitFor(() => expect(first.result.current.brand?.id).toBe('b1'))
    first.unmount()

    const second = renderHook(() => useMyBrand())
    expect(second.result.current.isLoading).toBe(false)
    expect(second.result.current.brand?.id).toBe('b1')
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2))
  })

  it('never shows another user’s brand', async () => {
    rpc.mockResolvedValue({ data: { id: 'b1', name: 'Brand' }, error: null })
    const { useMyBrand } = await import('@/hooks/useMyBrand')
    const first = renderHook(() => useMyBrand())
    await waitFor(() => expect(first.result.current.brand?.id).toBe('b1'))
    first.unmount()

    auth.user = { id: 'u2' }
    rpc.mockResolvedValue({ data: null, error: null })
    const other = renderHook(() => useMyBrand())
    expect(other.result.current.brand).toBeNull()
    expect(other.result.current.isLoading).toBe(true)
  })
})
