import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: () => Promise.resolve({ data: true, error: null }), from: vi.fn() } }))
vi.mock('@/lib/auth', () => ({
  useAuthStore: Object.assign(
    () => ({ user: { id: 'u1' }, profile: { id: 'u1', role: 'player', full_name: 'Sam Lee', avatar_url: null } }),
    { getState: () => ({ user: { id: 'u1' } }) },
  ),
}))
vi.mock('@/hooks/useUserPosts', () => ({ useUserPosts: () => ({ createPost: vi.fn(), createTransferPost: vi.fn(), createSigningPost: vi.fn(), updatePost: vi.fn() }) }))
const media = vi.hoisted(() => ({ phone: true }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => media.phone }))
vi.mock('@/components', () => ({ Avatar: () => null, RoleBadge: () => null }))
vi.mock('@/lib/composerDraft', () => ({ getDraft: () => ({ content: 'My saved draft', media: [] }), saveDraft: vi.fn(), clearDraft: vi.fn(), deleteUnpublishedMedia: vi.fn(), MAX_POST_MEDIA: 5 }))

import { PostComposerModal } from '@/components/home/PostComposerModal'

/** "Write a post with me": the post Hockia AI wrote opens in the composer, filled; without one, the saved draft. */
describe('PostComposerModal with a written post', () => {
  it('opens with the written post instead of the saved draft', () => {
    render(<PostComposerModal isOpen onClose={vi.fn()} onPostCreated={vi.fn()} initialText="We won 3-1 today." />)
    expect(screen.getByDisplayValue('We won 3-1 today.')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('My saved draft')).toBeNull()
  })

  it('an empty hand-over ("Write it myself") keeps the saved draft', () => {
    render(<PostComposerModal isOpen onClose={vi.fn()} onPostCreated={vi.fn()} initialText="" />)
    expect(screen.getByDisplayValue('My saved draft')).toBeInTheDocument()
  })

  it('editing has one Save on the phone, the one at the top', () => {
    render(<PostComposerModal isOpen onClose={vi.fn()} onPostCreated={vi.fn()} editingPost={{ id: 'p1', content: 'Old', images: null }} />)
    expect(screen.getAllByRole('button', { name: 'Save changes' })).toEqual([screen.getByTestId('composer-submit')])
  })
})
