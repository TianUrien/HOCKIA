import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const rpc = vi.hoisted(() => vi.fn())
const auth = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  profile: { role: 'brand' },
  refreshProfile: vi.fn().mockResolvedValue(undefined),
}))
const saved = vi.hoisted(() => ({ profile: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: { rpc, from: () => ({ update: (row: unknown) => ({ eq: async () => { saved.profile(row); return { error: null } } }) }) } }))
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

describe('the menu shows a brand’s new name or logo right after saving (2026-12-30)', () => {
  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ data: { id: 'b1', name: 'Brand' }, error: null })
    auth.user = { id: 'u1' }
    auth.refreshProfile.mockClear()
    saved.profile.mockClear()
    vi.resetModules()
  })

  const open = async () => {
    const { useMyBrand } = await import('@/hooks/useMyBrand')
    const view = renderHook(() => useMyBrand())
    await waitFor(() => expect(view.result.current.brand?.id).toBe('b1'))
    return view
  }

  it.each([[{ name: 'New name' }, { full_name: 'New name' }], [{ logo_url: 'https://x/logo.png' }, { avatar_url: 'https://x/logo.png' }]])(
    'saving %o reads the signed-in profile again, after it is stored',
    async (patch, row) => {
      const view = await open()
      await act(async () => { await view.result.current.updateBrand(patch) })
      expect(saved.profile).toHaveBeenCalledWith(row)
      expect(auth.refreshProfile).toHaveBeenCalledTimes(1)
      expect(saved.profile.mock.invocationCallOrder[0]).toBeLessThan(auth.refreshProfile.mock.invocationCallOrder[0])
    },
  )

  it('leaves it alone when neither changed, or when the save fails', async () => {
    const view = await open()
    await act(async () => { await view.result.current.updateBrand({ bio: 'About us' }) })
    rpc.mockResolvedValue({ data: null, error: new Error('no') })
    await act(async () => { await view.result.current.updateBrand({ name: 'Other' }) })
    expect(auth.refreshProfile).not.toHaveBeenCalled()
  })
})
