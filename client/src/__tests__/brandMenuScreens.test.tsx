import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'

// The brand menu's Followers and Products opened the old dashboard with its
// header, card and tabs (role walk 2026-12-16). On the phone they are screens.
const h = vi.hoisted(() => ({ rpc: vi.fn(), products: [] as unknown[], phone: true }))
vi.mock('@/lib/spring', async (orig) => ({ ...(await orig<typeof import('@/lib/spring')>()), prefersReducedMotion: () => true }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => h.phone }))
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc } }))
vi.mock('@/lib/auth', () => {
  const state = () => ({ user: { id: 'u1' }, profile: { id: 'u1', role: 'brand', full_name: 'Northline' }, refreshProfile: vi.fn() })
  return { useAuthStore: Object.assign((sel?: (s: unknown) => unknown) => (sel ? sel(state()) : state()), { getState: state }) }
})
vi.mock('@/components/Header', () => ({ default: () => <p>old header</p> }))
vi.mock('@/components/profile/v2/BrandProfileV2', () => ({ default: (p: { onOpenTab?: (t: string) => void }) => <button onClick={() => p.onOpenTab?.('products')}>brand profile</button> }))
vi.mock('@/hooks/useMyBrand', () => ({ useMyBrand: () => ({ brand: { id: 'b1', slug: 'northline', name: 'Northline', follower_count: 3 }, isLoading: false, refetch: vi.fn(), updateBrand: vi.fn() }) }))
vi.mock('@/hooks/useBrandProducts', () => ({ useBrandProducts: () => ({ products: h.products, isLoading: false, createProduct: vi.fn(), updateProduct: vi.fn(), deleteProduct: vi.fn() }) }))
vi.mock('@/hooks/useBrandPosts', () => ({ useBrandPosts: () => ({ posts: [], isLoading: false, createPost: vi.fn(), updatePost: vi.fn(), deletePost: vi.fn() }) }))
vi.mock('@/hooks/useBrandAnalytics', () => ({ useBrandAnalytics: () => ({ analytics: null }) }))
vi.mock('@/hooks/useBrandAmbassadors', () => ({ useBrandAmbassadors: () => ({ ambassadors: [], isLoading: false, total: 0, addAmbassador: vi.fn(), removeAmbassador: vi.fn(), loadMore: vi.fn(), hasMore: false }) }))
vi.mock('@/hooks/useBrandProfileStrength', () => ({ useBrandProfileStrength: () => ({ percentage: 50, buckets: [], loading: false, refresh: vi.fn() }) }))
vi.mock('@/hooks/useProfileFreshness', () => ({ useProfileFreshness: () => ({ nudge: null }) }))
vi.mock('@/hooks/useSearchAppearances', () => ({ useSearchAppearances: () => ({ summary: null }) }))
vi.mock('@/components/brands', () => ({
  BrandForm: () => null, BrandPostCard: () => null, AddPostModal: () => null, AddAmbassadorModal: () => null,
  ProductCard: () => <p>a product</p>,
  AddProductModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>add form</p> : null),
}))

import BrandDashboard from '@/pages/BrandDashboard'

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}
Element.prototype.scrollIntoView = vi.fn()
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 300)) })
async function open(path: string) {
  window.history.replaceState({ idx: 0, key: 'start' }, '', path)
  render(<BrowserRouter><Where /><Routes><Route path="/dashboard/profile" element={<BrandDashboard />} /></Routes></BrowserRouter>)
  await settle()
}

describe('brand sub-screens on the phone', () => {
  beforeEach(() => {
    h.phone = true
    h.products = [{ id: 'p1', name: 'Stick' }]
    h.rpc.mockReset().mockResolvedValue({ data: { total: 1, followers: [{ profile_id: 'f1', full_name: 'Sam Lee', avatar_url: null, role: 'coach', followed_at: '2026-12-01T00:00:00Z' }] }, error: null })
  })

  it('Followers is a screen with one title, the list and Back to the profile', async () => {
    await open('/dashboard/profile?tab=followers')
    const leaf = screen.getByTestId('brand-followers-leaf')
    expect(leaf.querySelectorAll('h1, h2')).toHaveLength(1)
    expect(leaf.textContent).toContain('Sam Lee')
    expect(leaf.textContent).not.toContain('old header')
    expect(screen.queryByRole('tab')).toBeNull()
    fireEvent.click(leaf.querySelector('button')!)
    await settle()
    expect(screen.queryByTestId('brand-followers-leaf')).toBeNull()
    expect(screen.getByTestId('where').textContent).toBe('/dashboard/profile')
  })

  it('Products opens from the profile, adds from the bar, and Back returns to the profile', async () => {
    await open('/dashboard/profile')
    fireEvent.click(screen.getByText('brand profile'))
    await settle()
    const leaf = screen.getByTestId('brand-products-leaf')
    expect(leaf.textContent).toContain('a product')
    expect(leaf.querySelectorAll('h1, h2')).toHaveLength(1)
    fireEvent.click(screen.getByTestId('brand-products-add'))
    expect(screen.getByText('add form')).toBeTruthy()
    act(() => window.history.back())
    await settle()
    expect(screen.getByTestId('where').textContent).toBe('/dashboard/profile')
    await waitFor(() => expect(screen.queryByTestId('brand-products-leaf')).toBeNull())
  })

  it('an empty list has one way to add: its own button', async () => {
    h.products = []
    await open('/dashboard/profile?tab=products')
    expect(screen.queryByTestId('brand-products-add')).toBeNull()
    fireEvent.click(screen.getByText('Add your first product'))
    expect(screen.getByText('add form')).toBeTruthy()
  })

  it('desktop keeps the tabs', async () => {
    h.phone = false
    await open('/dashboard/profile?tab=products')
    expect(screen.queryByTestId('brand-products-leaf')).toBeNull()
    expect(screen.getByText('old header')).toBeTruthy()
    expect(screen.getByText('a product')).toBeTruthy()
  })
})
