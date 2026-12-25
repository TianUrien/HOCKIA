/** Fault 82: the unfinished post keeps its photos for 7 days, and deleting them never touches a published one. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ count: 0 as number | null, error: null as unknown, invoke: vi.fn(), remove: vi.fn(), filters: [] as unknown[] }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: db.invoke },
    storage: { from: (bucket: string) => ({ remove: (paths: string[]) => { db.remove(bucket, paths); return Promise.resolve({ error: null }) } }) },
    from: () => ({ select: () => ({ eq: (c: string, v: string) => ({ contains: (col: string, json: string) => {
      db.filters.push([c, v, col, json]); return Promise.resolve({ count: db.count, error: db.error })
    } }) }) }),
  },
}))
import { clearDraft, deleteUnpublishedMedia, discardDraftOnSignOut, getDraft, saveDraft } from '@/lib/composerDraft'

const url = (user: string) => `https://x.supabase.co/storage/v1/object/public/user-posts/${user}/1_a.jpg`
const photo = { url: url('u1'), media_type: 'image' as const, order: 0 }
const video = { video_id: 'v1', media_type: 'video' as const, order: 1 }

beforeEach(() => {
  localStorage.clear(); vi.useRealTimers()
  db.count = 0; db.error = null; db.filters = []; db.invoke.mockReset().mockResolvedValue({ error: null }); db.remove.mockReset()
})

describe('composer draft', () => {
  it('keeps text, photos and a finished video, per member and per mode', () => {
    saveDraft('u1', 'post', { content: 'Hi', media: [photo, video] })
    expect(getDraft('u1', 'post')).toEqual({ content: 'Hi', media: [photo, video] })
    expect(getDraft('u2', 'post')).toEqual({ content: '', media: [] })
    expect(getDraft('u1', 'transfer')).toEqual({ content: '', media: [] })
  })
  it('keeps photos with no text; an empty post leaves nothing behind', () => {
    saveDraft('u1', 'post', { content: '', media: [photo] })
    expect(getDraft('u1', 'post').media).toEqual([photo])
    saveDraft('u1', 'post', { content: '  ', media: [] })
    expect(localStorage.length).toBe(0)
  })
  it('lasts 7 days, then goes with its files', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z'), toFake: ['Date'] })
    saveDraft('u1', 'post', { content: 'Hi', media: [photo] })
    vi.setSystemTime(new Date('2027-01-01T09:59:00Z'))
    expect(getDraft('u1', 'post').content).toBe('Hi')
    vi.setSystemTime(new Date('2027-01-01T10:00:00Z'))
    expect(getDraft('u1', 'post')).toEqual({ content: '', media: [] })
    expect(localStorage.length).toBe(0)
    await vi.waitFor(() => expect(db.remove).toHaveBeenCalledWith('user-posts', ['u1/1_a.jpg']))
  })
  it('a damaged entry reads as no draft', () => {
    localStorage.setItem('hockia-composer-draft:u1:post', '{oops')
    expect(getDraft('u1', 'post')).toEqual({ content: '', media: [] })
    localStorage.setItem('hockia-composer-draft:u1:post', JSON.stringify({ content: 4, media: [null, {}, photo], savedAt: Date.now() }))
    expect(getDraft('u1', 'post')).toEqual({ content: '', media: [photo] })
    clearDraft('u1', 'post')
    expect(localStorage.length).toBe(0)
  })
})

describe('deleteUnpublishedMedia', () => {
  it('deletes a photo no post shows, asking about the member\'s own posts', async () => {
    await deleteUnpublishedMedia('u1', [photo])
    expect(db.filters).toEqual([['author_id', 'u1', 'images', JSON.stringify([{ url: photo.url }])]])
    expect(db.remove).toHaveBeenCalledWith('user-posts', ['u1/1_a.jpg'])
  })
  it.each([
    ['a post shows it', 1, null],
    ['the check failed', null, { message: 'offline' }],
    ['the check gave no number', null, null],
  ])('keeps the file when %s', async (_name, count, error) => {
    db.count = count; db.error = error
    await deleteUnpublishedMedia('u1', [photo])
    expect(db.remove).not.toHaveBeenCalled()
  })
  it('leaves files outside the member\'s folder alone', async () => {
    await deleteUnpublishedMedia('u1', [{ ...photo, url: url('u2') }, { ...photo, url: 'https://cdn.example.com/a.jpg' }])
    expect(db.remove).not.toHaveBeenCalled()
  })
  it('a video goes through video-delete, and a failure never throws', async () => {
    db.invoke.mockRejectedValue(new Error('offline'))
    await expect(deleteUnpublishedMedia('u1', [video])).resolves.toBeUndefined()
    expect(db.invoke).toHaveBeenCalledWith('video-delete', { body: { videoId: 'v1' } })
  })
  it('signing out takes the draft and its files', async () => {
    saveDraft('u1', 'post', { content: 'Hi', media: [photo] })
    await discardDraftOnSignOut('u1')
    expect(localStorage.length).toBe(0)
    expect(db.remove).toHaveBeenCalledWith('user-posts', ['u1/1_a.jpg'])
  })
})
