import { act, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserPostFeedItem } from '@/types/homeFeed'

const db = vi.hoisted(() => ({ reads: {} as Record<string, () => Promise<{ data: unknown; error: unknown }>> }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      for (const k of ['select', 'eq', 'is']) q[k] = () => q
      q.maybeSingle = () => { const p = db.reads[table](); return Object.assign(p, { returns: () => p }) }
      return q
    },
  },
}))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => ({ user: null }) }))
vi.mock('@/components', () => ({ Header: ({ mobileHidden }: { mobileHidden?: boolean }) => (mobileHidden ? null : <p>app header</p>) }))
vi.mock('@/components/safety/useReportAction', () => ({ useReportAction: () => ({ item: null, sheet: null }) }))
vi.mock('@/lib/report', () => ({ canReport: () => false }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/components/home/cards/UserPostCard', () => ({
  UserPostCard: ({ item, onLikeUpdate, onDelete }: { item: UserPostFeedItem; onLikeUpdate: (id: string, liked: boolean, n: number) => void; onDelete: () => void }) => (
    <><button type="button" onClick={onDelete}>delete</button><button type="button" onClick={() => onLikeUpdate(item.post_id, true, item.like_count + 1)}>{`${item.content} ${item.like_count}`}</button></>
  ),
}))

import PostPage from '@/pages/PostPage'
import { openedPost, rememberOpenedPost } from '@/lib/openedPost'
import { announcePostChange } from '@/lib/postChanges'

const item = { post_id: 'p1', author_id: 'a1', content: 'From the card', like_count: 1, has_liked: false } as UserPostFeedItem
const row = { id: 'p1', author_id: 'a1', content: 'Latest', images: null, like_count: 4, comment_count: 0, created_at: '2026-12-19' }
const open = (openedFrom?: string) => render(<MemoryRouter initialEntries={[{ pathname: '/post/p1', state: openedFrom ? { openedFrom } : null }]}><Routes><Route path="/post/:postId" element={<PostPage />} /></Routes></MemoryRouter>)
const bar = () => {
  expect(screen.getByRole('button', { name: 'Back to Home' })).toBeInTheDocument()
  expect(screen.queryByText('app header')).toBeNull()
}

describe('a post page has its back bar in every state', () => {
  let answer: (v: { data: unknown; error: unknown }) => void = () => {}
  beforeEach(() => {
    window.history.replaceState(null, '')
    db.reads = {
      user_posts: () => new Promise((ok) => { answer = ok }),
      profiles: () => Promise.resolve({ data: { id: 'a1', full_name: 'Ana', avatar_url: null, role: 'player' }, error: null }),
    }
  })

  it('while it loads, then with the post', async () => {
    open(); bar()
    expect(screen.getByLabelText('Loading post')).toBeInTheDocument()
    answer({ data: row, error: null })
    expect(await screen.findByText('Latest 4')).toBeInTheDocument(); bar()
  })

  it('when it is not there, and when it could not load', async () => {
    const { unmount } = open()
    answer({ data: null, error: null })
    expect(await screen.findByText('Post not found')).toBeInTheDocument(); bar()
    unmount(); open()
    answer({ data: null, error: new Error('down') })
    expect(await screen.findByText(/load this post/)).toBeInTheDocument(); bar()
  })

  it('a tapped post is there at once, only that time, and a like given meanwhile stays', async () => {
    rememberOpenedPost(item)
    open(); bar()
    fireEvent.click(screen.getByText('From the card 1'))
    expect(openedPost('p1')).toBeNull()
    answer({ data: row, error: null })
    expect(await screen.findByText('Latest 2')).toBeInTheDocument()
  })

  it('says "Home" only when Back goes there', () => {
    window.history.replaceState({ idx: 2 }, '')
    const fromHome = open('/home')
    bar()
    fromHome.unmount()
    for (const from of ['/players/id/a1', undefined]) {
      const { unmount } = open(from)
      expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
      expect(screen.queryByText('Home')).toBeNull()
      unmount()
    }
  })

  it('a short post takes the whole width', () => {
    rememberOpenedPost(item)
    open()
    expect(screen.getByText('From the card 1').parentElement).toHaveClass('w-full', 'max-w-2xl')
  })

  it('going straight to another post shows nothing of the one before', async () => {
    render(<MemoryRouter initialEntries={['/post/p1']}><Link to="/post/p2">next</Link><Routes><Route path="/post/:postId" element={<PostPage />} /></Routes></MemoryRouter>)
    answer({ data: row, error: null })
    fireEvent.click(await screen.findByText('Latest 4'))
    fireEvent.click(screen.getByText('next'))
    expect(screen.queryByText(/Latest/)).toBeNull(); bar()
    answer({ data: { ...row, id: 'p2', content: 'Other' }, error: null })
    expect(await screen.findByText('Other 4')).toBeInTheDocument()
  })

  it('an edit shows at once, and a slower read of the old text does not undo it', async () => {
    rememberOpenedPost(item)
    open()
    act(() => announcePostChange('p2', { content: 'Another post', images: null }))
    act(() => announcePostChange('p1', { content: 'Edited', images: null }))
    expect(screen.getByText('Edited 1')).toBeInTheDocument()
    answer({ data: row, error: null })
    expect(await screen.findByText('Edited 4')).toBeInTheDocument()
  })

  it('deleting goes back to the screen that opened it, and Home only with nothing behind', () => {
    const at = (entries: string[]) => {
      rememberOpenedPost(item)
      return render(<MemoryRouter initialEntries={entries}><Routes><Route path="/post/:postId" element={<PostPage />} /><Route path="/home" element={<p>home</p>} /><Route path="/players/id/a1" element={<p>profile</p>} /></Routes></MemoryRouter>)
    }
    window.history.replaceState({ idx: 2 }, '')
    const inApp = at(['/home', '/players/id/a1', '/post/p1'])
    fireEvent.click(screen.getByText('delete'))
    expect(screen.getByText('profile')).toBeInTheDocument()
    inApp.unmount()
    window.history.replaceState(null, '')
    at(['/post/p1'])
    fireEvent.click(screen.getByText('delete'))
    expect(screen.getByText('home')).toBeInTheDocument()
  })

  it('a tapped post deleted meanwhile goes away', async () => {
    rememberOpenedPost(item)
    open()
    answer({ data: null, error: null })
    await waitFor(() => expect(screen.queryByText(/From the card/)).toBeNull())
    expect(screen.getByText('Post not found')).toBeInTheDocument()
  })
})
