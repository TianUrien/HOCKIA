import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The opportunities row never moves a post the member is looking at: the first
// posts wait up to 300 ms for it; later than that it goes below the screen.
const s = vi.hoisted(() => ({
  feed: { items: [] as Array<Record<string, unknown>>, isLoading: false, hasMore: false },
  rail: { items: [] as Array<{ id: string }>, loading: true },
  role: 'player',
}))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/hooks/useHomeFeed', () => ({
  useHomeFeed: () => ({
    ...s.feed, error: null, isFetchingNextPage: false, refetch: vi.fn(), loadMore: vi.fn(),
    updateItemLike: vi.fn(), removeItem: vi.fn(), prependItem: vi.fn(), patchItem: vi.fn(), newCount: 0, showNewItems: vi.fn(),
  }),
}))
vi.mock('@/hooks/useOpportunitiesForYou', () => ({ useOpportunitiesForYou: () => ({ ...s.rail, mode: 'newest' }) }))
vi.mock('@/hooks/useMemberAges', () => ({ useMemberAges: () => new Map() }))
vi.mock('@/hooks/useFeedAuthorContext', async () => {
  const { createContext } = await import('react')
  return { FeedAuthorContext: createContext(() => null), useFeedAuthorContext: () => () => null }
})
vi.mock('@/lib/auth', () => ({ useAuthStore: (select: (x: { profile: { role: string } }) => unknown) => select({ profile: { role: s.role } }) }))
vi.mock('@/lib/homeInstrumentation', () => ({
  HOME_V1_MODULES: { feed: { id: 'f', position: 2 }, rolesRail: { id: 'r', position: 3 } },
  recordCardImpression: vi.fn(), recordModuleImpression: vi.fn(), recordPostImpression: vi.fn(),
  scrollMilestonesCrossed: () => [], trackCardLinkClick: vi.fn(), trackFeedScroll: vi.fn(),
  useImpressionOnce: () => ({ current: null }),
}))
vi.mock('@/components/home/cards', () => ({ UserPostCard: ({ item }: { item: { feed_item_id: string } }) => <article data-testid={`row-${item.feed_item_id}`} /> }))
vi.mock('@/components/home/v1/RolesRail', () => ({ RolesRail: () => <div data-testid="row-rail" /> }))
vi.mock('@/components/home/v1/EndOfFeed', () => ({ EndOfFeed: () => <div data-testid="row-end" /> }))
vi.mock('@/components/home/v1/FeedOffer', () => ({ FeedOffer: () => null }))

import { HomeV1Feed } from '@/components/home/v1/HomeV1Feed'

const posts = (n: number) => Array.from({ length: n }, (_, i) => ({ feed_item_id: String(i + 1), item_type: 'user_post', post_id: String(i + 1), post_type: 'text' }))
const rows = () => screen.queryAllByTestId(/^row-/).map((e) => e.dataset.testid!.slice(4)).join(' ')
const ui = () => <HomeV1Feed header={null} />

describe('Home: where the opportunities row goes', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    s.role = 'player'
    s.feed = { items: [], isLoading: true, hasMore: false }
    s.rail = { items: [], loading: true }
    // Every post is 250 tall; 768 shows posts 1 to 4.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const i = [...document.querySelectorAll('[data-feed-card]')].indexOf(this)
      return { top: Math.max(0, i) * 250 } as DOMRect
    })
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  const feedArrives = (n: number) => { s.feed = { ...s.feed, items: posts(n), isLoading: false } }
  const railArrives = (n = 1) => { s.rail = { items: Array.from({ length: n }, (_, i) => ({ id: String(i) })), loading: false } }

  it('waits a moment and paints both together, the row after the second post', () => {
    const { rerender } = render(ui())
    feedArrives(6); rerender(ui())
    expect(rows()).toBe('')
    expect(screen.getByTestId('home-feed-skeleton')).toBeInTheDocument()
    railArrives(); rerender(ui())
    expect(rows()).toBe('1 2 rail 3 4 5 6 end')
  })

  it('stops waiting after 300 ms, and a late row goes below what is on screen', () => {
    const { rerender } = render(ui())
    feedArrives(6); rerender(ui())
    act(() => { vi.advanceTimersByTime(300) })
    expect(rows()).toBe('1 2 3 4 5 6 end')
    railArrives(); rerender(ui())
    expect(rows()).toBe('1 2 3 4 rail 5 6 end')
  })

  it('puts a late row after the end when every post is on screen', () => {
    const { rerender } = render(ui())
    feedArrives(3); rerender(ui())
    act(() => { vi.advanceTimersByTime(300) })
    railArrives(); rerender(ui())
    expect(rows()).toBe('1 2 3 end rail')
  })

  it('shows no row and no gap without opportunities', () => {
    const { container, rerender } = render(ui())
    feedArrives(3); rerender(ui())
    railArrives(0); rerender(ui())
    expect(rows()).toBe('1 2 3 end')
    // One band between two posts, one before the end.
    expect(container.querySelectorAll('.h-2.bg-surface-subtle')).toHaveLength(3)
  })

  it('never makes a club wait', () => {
    s.role = 'club'
    const { rerender } = render(ui())
    feedArrives(3); rerender(ui())
    expect(rows()).toBe('1 2 3 end')
  })

  it('shows posts already loaded at once on the way back to Home', () => {
    feedArrives(6)
    render(ui())
    expect(rows()).toBe('1 2 3 4 5 6 end')
  })
})
