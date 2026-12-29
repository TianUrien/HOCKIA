/** Fault 82: closing the composer keeps the photos and videos, not only the text. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({
  uid: 'u1' as string | null,
  upload: vi.fn(), del: vi.fn(), track: vi.fn(), createPost: vi.fn(),
  videoDone: null as null | ((r: unknown) => void),
}))
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: () => Promise.resolve({ data: true, error: null }), from: vi.fn(),
  storage: { from: () => ({ upload: h.upload, getPublicUrl: (name: string) => ({ data: { publicUrl: `https://x/storage/v1/object/public/user-posts/${name}` } }) }) },
} }))
vi.mock('@/lib/auth', () => {
  const user = { id: 'u1' }, profile = { id: 'u1', role: 'player', full_name: 'Sam Lee', avatar_url: null }
  return { useAuthStore: Object.assign(() => ({ user, profile }), { getState: () => ({ user: h.uid ? { id: h.uid } : null }) }) }
})
vi.mock('@/hooks/useUserPosts', () => ({ useUserPosts: () => ({ createPost: h.createPost, createTransferPost: vi.fn(), createSigningPost: vi.fn(), updatePost: vi.fn() }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/components', () => ({ Avatar: () => null, RoleBadge: () => null }))
vi.mock('@/lib/imageOptimization', () => ({ validateImage: () => ({ valid: true }), optimizeImage: (f: File) => Promise.resolve(f) }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: h.track }))
vi.mock('@/lib/uploadManager', () => ({ useUploadManager: Object.assign(() => ({}), {
  getState: () => ({ uploads: {}, startVideoUpload: (p: { onComplete: (r: unknown) => void }) => { h.videoDone = p.onComplete; return 'up1' } }),
  subscribe: () => () => {},
}) }))
vi.mock('@/lib/composerDraft', async (orig) => ({ ...(await orig<typeof import('@/lib/composerDraft')>()), deleteUnpublishedMedia: h.del }))
vi.mock('@/components/home/PostMediaUploader', () => ({
  PostMediaUploader: ({ media, onAddImage, onAddVideo, onRemove }: { media: { url?: string; video_id?: string }[]; onAddImage: (f: File) => void; onAddVideo: (f: File) => void; onRemove: (i: number) => void }) => (
    <div>
      <button onClick={() => onAddImage(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))}>add photo</button>
      <button onClick={() => onAddVideo(new File(['x'], 'a.mp4', { type: 'video/mp4' }))}>add video</button>
      {media.map((m, i) => <button key={i} data-testid="item" onClick={() => onRemove(i)}>{m.url ?? m.video_id}</button>)}
    </div>
  ),
}))
import { PostComposerModal } from '@/components/home/PostComposerModal'
import { getDraft, saveDraft } from '@/lib/composerDraft'
import { useToastStore } from '@/lib/toast'

const photo = (n: string) => ({ url: `https://x/storage/v1/object/public/user-posts/u1/${n}.jpg`, media_type: 'image' as const, order: 0 })
type Props = Partial<Parameters<typeof PostComposerModal>[0]>
const ui = (p: Props = {}) => <PostComposerModal isOpen onClose={vi.fn()} onPostCreated={vi.fn()} {...p} />
const cancel = () => fireEvent.click(screen.getByTestId('composer-cancel'))
const items = () => screen.queryAllByTestId('item')
const events = (name: string) => h.track.mock.calls.filter((c) => c[0] === name).map((c) => c[3])

const toasts = () => useToastStore.getState().toasts.map((x) => x.message)

beforeEach(() => {
  useToastStore.getState().clearToasts()
  localStorage.clear(); h.uid = 'u1'; h.videoDone = null
  h.upload.mockReset().mockResolvedValue({ error: null }); h.del.mockReset().mockResolvedValue(undefined); h.track.mockReset()
  h.createPost.mockReset().mockResolvedValue({ success: true, post_id: 'p1' })
})

describe('PostComposerModal keeps the photos of an unfinished post', () => {
  it('closing and opening again shows the photo, with the restored row', async () => {
    const { rerender } = render(ui())
    fireEvent.click(screen.getByText('add photo'))
    await waitFor(() => expect(items()).toHaveLength(1))
    cancel()
    expect(events('post_composer_close')).toEqual([{ has_text: false, media_count: 1 }])
    rerender(ui({ isOpen: false })); rerender(ui())
    expect(items()).toHaveLength(1)
    expect(screen.getByText('Draft restored')).toBeInTheDocument()
    expect(events('post_draft_restored')).toEqual([{ has_text: false, media_count: 1 }])
    expect(h.del).not.toHaveBeenCalled()
  })

  it('a photo or video that finishes after closing goes into the draft, unless the member signed out', async () => {
    let finish: (v: unknown) => void = () => {}
    h.upload.mockReturnValue(new Promise((r) => { finish = r }))
    const { rerender } = render(ui())
    fireEvent.click(screen.getByText('add photo'))
    fireEvent.click(screen.getByText('add video'))
    await waitFor(() => expect(h.upload).toHaveBeenCalled())
    cancel(); rerender(ui({ isOpen: false }))
    await act(async () => { finish({ error: null }) })
    act(() => h.videoDone?.({ videoId: 'v1', width: 1, height: 1, duration: 3 }))
    expect(getDraft('u1', 'post').media.map((m) => [m.media_type, m.order])).toEqual([['image', 0], ['video', 1]])
    h.uid = null; localStorage.clear()
    act(() => h.videoDone?.({ videoId: 'v2' }))
    expect(localStorage.length).toBe(0)
  })

  it('a video from a closed composer lands in the new post on screen, not in a post being edited', () => {
    const first = render(ui())
    fireEvent.click(screen.getByText('add video'))
    first.unmount()
    const edit = render(ui({ editingPost: { id: 'p1', content: 'Old', images: null } }))
    act(() => h.videoDone?.({ videoId: 'v1' }))
    expect(items()).toHaveLength(0)
    edit.unmount()
    render(ui())
    act(() => h.videoDone?.({ videoId: 'v2' }))
    expect(items().map((i) => i.textContent)).toEqual(['v1', 'v2'])
  })

  it('removing a photo deletes its file and saves at once', () => {
    saveDraft('u1', 'post', { content: '', media: [photo('a'), photo('b')] })
    render(ui())
    fireEvent.click(items()[0])
    expect(h.del).toHaveBeenCalledWith('u1', [expect.objectContaining({ url: photo('a').url })])
    expect(getDraft('u1', 'post').media.map((m) => [m.url, m.order])).toEqual([[photo('b').url, 0]])
  })

  it('Discard clears the text and the photos with their files', () => {
    saveDraft('u1', 'post', { content: 'Hi', media: [photo('a')] })
    render(ui())
    fireEvent.click(screen.getByText('Discard'))
    expect(items()).toHaveLength(0)
    expect(screen.queryByDisplayValue('Hi')).toBeNull()
    expect(h.del).toHaveBeenCalledWith('u1', [expect.objectContaining({ url: photo('a').url })])
    expect(localStorage.length).toBe(0)
  })

  it('publishing clears the draft and keeps the files; while it runs nothing can be removed', async () => {
    let done: (v: unknown) => void = () => {}
    h.createPost.mockReturnValue(new Promise((r) => { done = r }))
    saveDraft('u1', 'post', { content: 'Hi', media: [photo('a')] })
    render(ui())
    fireEvent.click(screen.getByTestId('composer-submit'))
    fireEvent.click(items()[0]); fireEvent.click(screen.getByText('Discard'))
    expect(items()).toHaveLength(1)
    await act(async () => { done({ success: true, post_id: 'p1' }) })
    expect(h.createPost).toHaveBeenCalledWith('Hi', [expect.objectContaining({ url: photo('a').url })], 'text')
    expect(localStorage.length).toBe(0)
    expect(h.del).not.toHaveBeenCalled()
  })

  it('editing a published post: its own photo is not deleted, a new one is, and the draft is untouched', async () => {
    saveDraft('u1', 'post', { content: 'My draft', media: [photo('d')] })
    const before = localStorage.getItem('hockia-composer-draft:u1:post')
    render(ui({ editingPost: { id: 'p1', content: 'Old', images: [{ url: photo('live').url, order: 0 }] } }))
    fireEvent.click(items()[0])
    expect(h.del).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('add photo'))
    await waitFor(() => expect(items()).toHaveLength(1))
    fireEvent.click(items()[0])
    expect(h.del).toHaveBeenCalledTimes(1)
    cancel()
    expect(localStorage.getItem('hockia-composer-draft:u1:post')).toBe(before)
  })

  const written = (draft: { content: string; media: ReturnType<typeof photo>[] }, onClose = vi.fn()) => {
    saveDraft('u1', 'post', draft)
    const before = localStorage.getItem('hockia-composer-draft:u1:post')
    const view = render(ui({ initialText: 'We won 3-1 today.', onClose }))
    expect(screen.getByDisplayValue('We won 3-1 today.')).toBeInTheDocument()
    expect(items()).toHaveLength(0)
    return { before, onClose, view, now: () => localStorage.getItem('hockia-composer-draft:u1:post') }
  }

  it.each([
    ['photos', { content: 'My draft', media: [photo('d')] }],
    ['only text', { content: 'My draft', media: [] }],
  ])('a Hockia AI post next to a draft with %s: closing asks, and touches nothing until the answer', async (_n, draft) => {
    const { before, onClose, now } = written(draft)
    cancel()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByText('It replaces your saved draft.')).toBeInTheDocument()
    expect(now()).toBe(before)
    fireEvent.click(screen.getByText('Keep my draft'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(now()).toBe(before)
    expect(toasts()).toEqual([])
  })

  it('"Keep this post" takes the place of the draft, whose files go; a late photo joins it', async () => {
    let finish: (v: unknown) => void = () => {}
    h.upload.mockReturnValue(new Promise((r) => { finish = r }))
    const { onClose, view } = written({ content: 'My draft', media: [photo('d')] })
    fireEvent.click(screen.getByText('add photo'))
    await waitFor(() => expect(h.upload).toHaveBeenCalled())
    cancel()
    await act(async () => { fireEvent.click(screen.getByTestId('composer-keep-yes')) })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(h.del).toHaveBeenCalledWith('u1', [expect.objectContaining({ url: photo('d').url })])
    expect(toasts()).toEqual(['Draft saved'])
    view.unmount()
    await act(async () => { finish({ error: null }) })
    expect(getDraft('u1', 'post')).toEqual({ content: 'We won 3-1 today.', media: [expect.objectContaining({ media_type: 'image' })] })
    expect(toasts()).toEqual(['Draft saved'])
  })

  it('"Keep my draft" deletes the photos of the other post, a late one too', async () => {
    const { before, now, view } = written({ content: 'My draft', media: [] })
    fireEvent.click(screen.getByText('add photo'))
    await waitFor(() => expect(items()).toHaveLength(1))
    fireEvent.click(screen.getByText('add video'))
    cancel()
    fireEvent.click(screen.getByText('Keep my draft'))
    expect(h.del).toHaveBeenCalledTimes(1)
    view.unmount()
    act(() => h.videoDone?.({ videoId: 'v1' }))
    expect(h.del).toHaveBeenLastCalledWith('u1', [expect.objectContaining({ video_id: 'v1' })])
    expect(now()).toBe(before)
  })

  it('a tap outside the question goes back to the post; an emptied post closes with no question', () => {
    const { onClose } = written({ content: 'My draft', media: [] })
    cancel()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('We won 3-1 today.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } })
    cancel()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('publishing the Hockia AI post leaves the saved draft', async () => {
    const { before, now } = written({ content: 'My draft', media: [photo('d')] })
    await act(async () => { fireEvent.click(screen.getByTestId('composer-submit')) })
    expect(h.createPost).toHaveBeenCalled()
    expect(now()).toBe(before)
  })

  it('no draft saved: a Hockia AI post is kept like any other, with no question', () => {
    const onClose = vi.fn()
    render(ui({ initialText: 'We won 3-1 today.', onClose }))
    cancel()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(getDraft('u1', 'post').content).toBe('We won 3-1 today.')
    expect(toasts()).toEqual(['Draft saved'])
  })

  it('when the device refuses to store: closing does not say saved, and "Keep this post" stays open and says why', async () => {
    const full = () => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    const { before, onClose, now, view } = written({ content: 'My draft', media: [photo('d')] })
    let spy = full()
    cancel()
    await act(async () => { fireEvent.click(screen.getByTestId('composer-keep-yes')) })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByText('Failed to save post')).toBeInTheDocument()
    expect(h.del).not.toHaveBeenCalled()
    expect(now()).toBe(before)
    spy.mockRestore(); view.unmount(); localStorage.clear()
    render(ui())
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hi' } })
    spy = full()
    cancel()
    spy.mockRestore()
    expect(toasts()).toEqual([])
  })

  it('closed while the only video is still uploading: says "Draft saved" once it lands, and only once', () => {
    const { unmount } = render(ui())
    fireEvent.click(screen.getByText('add video'))
    const first = h.videoDone
    fireEvent.click(screen.getByText('add video'))
    cancel()
    expect(toasts()).toEqual([])
    unmount()
    act(() => first?.({ videoId: 'v1' }))
    act(() => h.videoDone?.({ videoId: 'v2' }))
    expect(getDraft('u1', 'post').media).toHaveLength(2)
    expect(toasts()).toEqual(['Draft saved'])
  })

  it("photos picked before opening (Home's photo button) join the saved draft, and are kept", async () => {
    saveDraft('u1', 'post', { content: 'My draft', media: [photo('d')] })
    render(ui({ initialImageFiles: [new File(['x'], 'n.jpg', { type: 'image/jpeg' })] }))
    await waitFor(() => expect(items()).toHaveLength(2))
    cancel()
    expect(getDraft('u1', 'post').content).toBe('My draft')
    expect(getDraft('u1', 'post').media).toHaveLength(2)
  })

  it('says so when they do not all fit', async () => {
    saveDraft('u1', 'post', { content: '', media: ['a', 'b', 'c', 'd'].map(photo) })
    const file = () => new File(['x'], 'n.jpg', { type: 'image/jpeg' })
    render(ui({ initialImageFiles: [file(), file()] }))
    await waitFor(() => expect(screen.getByText('Photo or video, up to 5')).toBeInTheDocument())
    expect(items()).toHaveLength(5)
  })

  it('closing says the draft is saved, and says nothing when nothing was written', () => {
    const { unmount } = render(ui())
    cancel()
    expect(toasts()).toEqual([])
    unmount(); render(ui())
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hi' } })
    cancel()
    expect(toasts()).toEqual(['Draft saved'])
  })

  it('Discard keeps the photo picked in this opening', async () => {
    saveDraft('u1', 'post', { content: 'Old', media: [photo('old')] })
    render(ui({ initialImageFiles: [new File(['x'], 'n.jpg', { type: 'image/jpeg' })] }))
    await waitFor(() => expect(items()).toHaveLength(2))
    fireEvent.click(screen.getByText('Discard'))
    expect(items()).toHaveLength(1)
    expect(items()[0].textContent).not.toBe(photo('old').url)
    expect(h.del).toHaveBeenCalledWith('u1', [expect.objectContaining({ url: photo('old').url })])
    expect(getDraft('u1', 'post')).toEqual({ content: '', media: [expect.objectContaining({ order: 0 })] })
  })

  it('a sixth item never gets in, on screen or into the saved draft: its file is deleted', () => {
    const first = render(ui())
    fireEvent.click(screen.getByText('add video'))
    first.unmount()
    const five = ['a', 'b', 'c', 'd', 'e'].map(photo)
    saveDraft('u1', 'post', { content: '', media: five })
    act(() => h.videoDone?.({ videoId: 'v1' }))
    expect(getDraft('u1', 'post').media).toHaveLength(5)
    render(ui())
    act(() => h.videoDone?.({ videoId: 'v2' }))
    expect(items()).toHaveLength(5)
    expect(screen.getByText('Photo or video, up to 5')).toBeInTheDocument()
    expect(h.del.mock.calls.map((c) => c[1][0].video_id)).toEqual(['v1', 'v2'])
  })
})
