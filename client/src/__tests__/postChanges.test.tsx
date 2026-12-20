import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

const posts = () => [{ post_id: 'p1', feed_item_id: 'p1', content: 'Old', images: null }, { post_id: 'p2', feed_item_id: 'p2', content: 'Other', images: null }]
vi.mock('@/lib/supabase', () => {
  const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok) }
  for (const k of ['select', 'eq', 'in', 'order', 'limit', 'maybeSingle']) q[k] = () => q
  return { supabase: { from: () => q, rpc: (name: string) => Promise.resolve({ data: name === 'get_profile_posts' ? { items: posts(), total: 2 } : name.endsWith('user_post') ? { success: true } : [], error: null }) } }
})
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ refreshProfile: vi.fn() }) }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))

import { useUserPosts } from '@/hooks/useUserPosts'
import { useProfileScrollData } from '@/hooks/useProfileScrollData'
import { useClubProfileScrollData } from '@/hooks/useClubProfileScrollData'

// iPhone, 20 Dec: an edited post kept its old text on its page and on the
// profile behind it, so the edit looked failed.
describe('an edited or deleted post changes everywhere at once', () => {
  it('in the feed, on a profile on screen, and on one opened again', async () => {
    const client = new QueryClient()
    client.setQueryData(['home-feed', 'v2'], { pages: [{ items: [...posts(), { item_type: 'milestone' }], total: 3 }], pageParams: [0] })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const player = renderHook(() => useProfileScrollData('player'))
    const club = renderHook(() => useClubProfileScrollData('club', null, false))
    await waitFor(() => { expect(player.result.current.posts).toHaveLength(2); expect(club.result.current.posts).toHaveLength(2) })
    club.unmount()
    const { result } = renderHook(() => useUserPosts(), { wrapper })
    const feed = () => (client.getQueryData(['home-feed', 'v2']) as { pages: Array<{ items: Array<{ content?: string }> }> }).pages[0].items.map((i) => i.content)

    await act(async () => { await result.current.updatePost('p1', 'New', null) })
    expect(feed()).toEqual(['New', 'Other', undefined])
    expect(player.result.current.posts[0].content).toBe('New')
    const again = renderHook(() => useClubProfileScrollData('club', null, false))
    expect(again.result.current.posts[0].content).toBe('New')

    await act(async () => { await result.current.deletePost('p1') })
    expect(feed()).toEqual(['Other', undefined])
    for (const view of [player, again]) {
      expect(view.result.current.posts.map((p) => p.post_id)).toEqual(['p2'])
      expect(view.result.current.postCount).toBe(1)
    }
  })
})
