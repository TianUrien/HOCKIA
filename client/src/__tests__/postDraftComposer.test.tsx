import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

const invoke = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))

import { PostDraftComposer } from '@/components/hockiaAi/PostDraftComposer'
import { draftPost, usePostDraftHandoff } from '@/lib/postDraft'

/**
 * "Write a post with me" (Create with Hockia AI, founder decision 3,
 * 2026-12-11): the member says what happened, post-draft writes the post and
 * it goes to the Home composer. Nothing is posted here.
 */
describe('draftPost', () => {
  beforeEach(() => invoke.mockReset())

  it('sends the words and the language, and returns the post', async () => {
    invoke.mockResolvedValue({ data: { post: 'We won 3-1.' }, error: null })
    expect(await draftPost('we won 3-1')).toEqual({ post: 'We won 3-1.' })
    expect(invoke).toHaveBeenCalledWith('post-draft', { body: { note: 'we won 3-1', locale: 'en' } })
  })

  it('a limit stays a limit; anything else is unavailable', async () => {
    invoke.mockResolvedValue({ data: { post: null, reason: 'limit' }, error: null })
    expect(await draftPost('x y z')).toEqual({ post: null, reason: 'limit' })
    invoke.mockResolvedValue({ data: null, error: new Error('boom') })
    expect(await draftPost('x y z')).toEqual({ post: null, reason: 'unavailable' })
    invoke.mockResolvedValue({ data: { post: '   ' }, error: null })
    expect(await draftPost('x y z')).toEqual({ post: null, reason: 'unavailable' })
  })

  it('the handoff gives the post to the composer once', () => {
    usePostDraftHandoff.getState().hand('Hello')
    expect(usePostDraftHandoff.getState().take()).toBe('Hello')
    expect(usePostDraftHandoff.getState().take()).toBeNull()
  })
})

describe('PostDraftComposer', () => {
  beforeEach(() => invoke.mockReset())

  it('needs a few characters before it writes, then hands the post over', async () => {
    invoke.mockResolvedValue({ data: { post: 'First win of the season.' }, error: null })
    const onWritten = vi.fn()
    render(<PostDraftComposer onWritten={onWritten} onWriteMyself={vi.fn()} />)
    const send = screen.getByTestId('hockia-ai-post-send')
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByTestId('hockia-ai-post-input'), { target: { value: 'we won today' } })
    await act(async () => { fireEvent.click(send) })
    // The permission check comes first (fault 71), so the answer is a moment later.
    await waitFor(() => expect(onWritten).toHaveBeenCalledWith('First win of the season.'))
  })

  it('says why when it cannot write, and keeps the words to try again', async () => {
    invoke.mockResolvedValue({ data: { post: null, reason: 'limit' }, error: null })
    const onWritten = vi.fn()
    render(<PostDraftComposer onWritten={onWritten} onWriteMyself={vi.fn()} />)
    fireEvent.change(screen.getByTestId('hockia-ai-post-input'), { target: { value: 'we won today' } })
    await act(async () => { fireEvent.click(screen.getByTestId('hockia-ai-post-send')) })
    expect(await screen.findByTestId('hockia-ai-post-failed')).toHaveTextContent('Try again tomorrow')
    expect(screen.getByTestId('hockia-ai-post-input')).toHaveValue('we won today')
    expect(onWritten).not.toHaveBeenCalled()
  })

  it('"Write it myself" opens the composer without asking Hockia AI', () => {
    const onWriteMyself = vi.fn()
    render(<PostDraftComposer onWritten={vi.fn()} onWriteMyself={onWriteMyself} />)
    fireEvent.click(screen.getByTestId('hockia-ai-post-myself'))
    expect(onWriteMyself).toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  })
})
