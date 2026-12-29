/** A post is free (founder 2026-12-29): no "Post" or "Question" to choose; clubs keep one "New signing" chip. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ role: 'player', phone: true, createPost: vi.fn(), signing: vi.fn(), people: [] as unknown[] }))
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: () => Promise.resolve({ data: h.people, error: null }), from: vi.fn(), storage: { from: vi.fn() } } }))
vi.mock('@/lib/auth', () => ({ useAuthStore: Object.assign(
  (sel?: (s: unknown) => unknown) => { const s = { user: { id: 'u1' }, profile: { id: 'u1', role: h.role, full_name: 'Sam Lee', avatar_url: null } }; return sel ? sel(s) : s },
  { getState: () => ({ user: { id: 'u1' } }) },
) }))
vi.mock('@/hooks/useUserPosts', () => ({ useUserPosts: () => ({ createPost: h.createPost, createSigningPost: h.signing, createTransferPost: vi.fn(), updatePost: vi.fn(), deletePost: vi.fn() }) }))
vi.mock('@/hooks/usePostInteractions', () => ({ usePostInteractions: () => ({ toggleLike: vi.fn(), fetchComments: () => Promise.resolve({ comments: [], total: 2 }), createComment: vi.fn(), deleteComment: vi.fn() }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => h.phone }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))

import { PostComposerModal } from '@/components/home/PostComposerModal'
import { UserPostCard } from '@/components/home/cards/UserPostCard'
import { pickPlaceholder } from '@/lib/composerPlaceholders'
import type { UserPostFeedItem } from '@/types/homeFeed'

const composer = () => render(<MemoryRouter><PostComposerModal isOpen onClose={vi.fn()} onPostCreated={vi.fn()} /></MemoryRouter>)
const text = () => screen.getAllByRole('textbox').find((x) => x.tagName === 'TEXTAREA') as HTMLTextAreaElement
const chip = () => screen.queryByTestId('composer-signing')

beforeEach(() => {
  localStorage.clear(); h.role = 'player'; h.phone = true
  h.createPost.mockReset().mockResolvedValue({ success: true, post_id: 'p1' })
  h.signing.mockReset().mockResolvedValue({ success: true, post_id: 's1' }); h.people = []
})

describe('the post editor', () => {
  it.each(['player', 'coach', 'umpire', 'brand'])('a %s has nothing to choose', (role) => {
    h.role = role
    composer()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(chip()).toBeNull()
    expect(screen.queryByText('Question')).toBeNull()
    expect(screen.getByText('Create post')).toBeInTheDocument()
  })

  it.each([true, false])('a club turns "New signing" on and off, and its text waits (phone: %s)', (phone) => {
    h.role = 'club'; h.phone = phone
    composer()
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.change(text(), { target: { value: 'Trials on Saturday' } })
    fireEvent.click(chip()!)
    expect(chip()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByPlaceholderText('Player or coach')).toBeInTheDocument()
    fireEvent.click(chip()!)
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByPlaceholderText('Player or coach')).toBeNull()
    expect(text().value).toBe('Trials on Saturday')
  })

  it('a signing sends only what its form shows, and the free post waits as a draft', async () => {
    h.role = 'club'
    h.people = [{ id: 'pl1', full_name: 'Alex Kim', role: 'player', avatar_url: null, position: null }]
    const photo = { url: 'https://x.test/user-posts/u1/a.jpg', order: 0 }
    localStorage.setItem('hockia-composer-draft:u1:post', JSON.stringify({ content: 'Trials on Saturday', media: [photo], savedAt: Date.now() }))
    // Text an older version left in the signing's own slot.
    localStorage.setItem('hockia-composer-draft:u1:transfer', JSON.stringify({ content: 'Old caption', media: [], savedAt: Date.now() }))
    const onClose = vi.fn(); const onPostCreated = vi.fn()
    render(<MemoryRouter><PostComposerModal isOpen onClose={onClose} onPostCreated={onPostCreated} /></MemoryRouter>)
    fireEvent.click(chip()!)
    fireEvent.change(screen.getByPlaceholderText('Player or coach'), { target: { value: 'Alex' } })
    fireEvent.click(await screen.findByText('Alex Kim'))
    fireEvent.click(screen.getAllByRole('button', { name: /announce/i })[0])
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(h.signing).toHaveBeenCalledTimes(1)
    expect(h.signing.mock.calls[0].slice(0, 3)).toEqual(['pl1', null, null])
    expect(onPostCreated.mock.calls[0][0]).toMatchObject({ post_type: 'signing', images: null, content: 'Welcome Alex Kim to Sam Lee!' })
    const kept = JSON.parse(localStorage.getItem('hockia-composer-draft:u1:post')!)
    expect(kept.content).toBe('Trials on Saturday')
    expect(kept.media).toEqual([photo])
    expect(localStorage.getItem('hockia-composer-draft:u1:transfer')).toBeNull()
  })

  it('a text that asks something is sent as any other post', async () => {
    composer()
    fireEvent.change(text(), { target: { value: 'Which stick for a beginner?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish post' }))
    await waitFor(() => expect(h.createPost).toHaveBeenCalledTimes(1))
    expect(h.createPost.mock.calls[0]).toEqual(['Which stick for a beginner?', null])
  })

  it.each([['club', true], ['brand', true], ['player', false]])('the picture of a %s without a photo is a rounded square: %s', (role, square) => {
    h.role = role as string
    composer()
    const tile = screen.getAllByTestId('role-placeholder')[0].parentElement!
    expect(tile.className.includes('!rounded-[25%]')).toBe(square)
  })

  it('one example invites players and coaches to ask', () => {
    expect(pickPlaceholder('player', 0.99)).toBe('Got a question? Ask the community.')
    expect(pickPlaceholder('coach', 0.99)).toBe('Got a question? Ask the community.')
  })
})

describe('a post an older app sent as a question', () => {
  const item = { item_type: 'user_post', feed_item_id: 'f1', post_id: 'p9', post_type: 'question', author_id: 'u1', author_name: 'Sam Lee', author_avatar: null, author_role: 'player', content: 'Any club in Ghent?', images: null, metadata: null, like_count: 0, comment_count: 2, has_liked: false, created_at: new Date().toISOString() } as unknown as UserPostFeedItem

  it('looks and behaves like any other', async () => {
    render(<MemoryRouter><UserPostCard item={item} /></MemoryRouter>)
    expect(screen.getByTestId('user-post-card')).toBeInTheDocument()
    expect(screen.queryByText('Question')).toBeNull()
    expect(screen.queryByText('Answer')).toBeNull()
    expect(screen.queryByText('Top answer')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Comments/ }))
    expect(await screen.findByPlaceholderText('Add a comment')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /options/i }))
    expect(await screen.findByText('Edit post')).toBeInTheDocument()
    expect(screen.getByText('Delete post')).toBeInTheDocument()
  })
})
