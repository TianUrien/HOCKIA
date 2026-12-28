import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UploadCut } from '@/lib/resumableUpload'

interface On { onProgress: (s: number, t: number) => void; onResumed: () => void; onCut: (c: UploadCut, e: Error) => void; onDone: () => void }
const m = vi.hoisted(() => ({ invoke: vi.fn(), start: vi.fn(), track: vi.fn(), status: { value: 'processing' }, update: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: m.invoke },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: m.status.value } }) }) }),
      update: (v: unknown) => { m.update(v); return { eq: async () => ({ error: null }) } },
    }),
  },
}))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: { profile: null }) => unknown) => pick({ profile: null }) }))
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/lib/imageOptimization', () => ({ getVideoDuration: async () => 50 }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: m.track }))
vi.mock('@/lib/resumableUpload', () => ({ startResumableUpload: m.start }))

import UploadVideoModal from '@/components/media/UploadVideoModal'
import { handleNativeBack, backOverlayCount, pressEscape } from '@/lib/nativeBack'

const file = Object.defineProperty(new File(['x'], 'semi.mp4', { type: 'video/mp4' }), 'size', { value: 100_000_000 })
const transfer = { pause: vi.fn(), resume: vi.fn(), stop: vi.fn() }
const props = { onClose: vi.fn(), onUploaded: vi.fn(), onProcessed: vi.fn() }
const on = (n = 0): On => m.start.mock.calls[n][2] as On
const steps = () => m.track.mock.calls.map((c) => (c[3] as { step: string }).step)
const deleted = () => m.invoke.mock.calls.filter((c) => c[0] === 'video-delete').map((c) => (c[1] as { body: { videoId: string } }).body.videoId)
const begin = async () => {
  render(<UploadVideoModal isOpen kind="full_match" {...props} />)
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
  await waitFor(() => expect(m.start).toHaveBeenCalledTimes(1))
  act(() => on().onProgress(42_500_000, 100_000_000))
}
const cut = (n: number, c: UploadCut) => act(() => on(n).onCut(c, new Error('lost')))

beforeEach(() => {
  vi.clearAllMocks()
  m.status.value = 'processing'
  let id = 0
  m.invoke.mockImplementation(async (fn: string) => (fn === 'video-create-upload' ? { data: { videoId: `v${++id}`, tusUploadUrl: 'https://upload.test' }, error: null } : { data: {}, error: null }))
  m.start.mockReturnValue(transfer)
})

describe('a profile video on its way', () => {
  it('says to keep Hockia open, with the percentage', async () => {
    await begin()
    expect(screen.getByText(/^Keep Hockia open until it finishes/)).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
    expect(screen.getByText('100 MB')).toBeInTheDocument()
  })

  it('X, Cancel and Escape ask first, and the upload goes on meanwhile', async () => {
    await begin()
    for (const leave of [() => fireEvent.click(screen.getByRole('button', { name: 'Close' })), () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })), () => fireEvent.keyDown(document.body, { key: 'Escape' })]) {
      leave()
      expect(screen.getByText("It's at 42%. If you stop, you'll have to start again.")).toBeInTheDocument()
      expect(transfer.stop).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Keep uploading' }))
      expect(screen.getByRole('progressbar')).toBeInTheDocument()
    }
    expect(transfer.resume).not.toHaveBeenCalled()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it("Android's Back asks too, and never leaves the screen", async () => {
    await begin()
    const goBack = vi.fn()
    let answers = 0
    const nativeBack = await import('@/lib/nativeBack')
    const noted = vi.spyOn(nativeBack, 'noteBackAnswered').mockImplementation(() => { answers++ })
    let done = ''
    await act(async () => { done = await handleNativeBack(true, { overlayCount: backOverlayCount, pressEscape, answers: () => answers, goBack, leaveApp: vi.fn(), wait: async () => {} }) })
    noted.mockRestore()
    expect(screen.getByText('Stop uploading the video?')).toBeInTheDocument()
    expect(done).toBe('answered')
    expect(goBack).not.toHaveBeenCalled()
  })

  it('stopping leaves nothing behind', async () => {
    await begin()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop uploading' }))
    expect(transfer.stop).toHaveBeenCalledTimes(1)
    expect(deleted()).toEqual(['v1'])
    expect(props.onClose).toHaveBeenCalledTimes(1)
    await act(async () => {})
    expect(props.onUploaded).not.toHaveBeenCalled()
    expect(steps()).toEqual(['started', 'stopped'])
  })

  it('a lost connection shows what was kept and goes on from there', async () => {
    await begin()
    cut(0, { saved: 31_000_000, expired: false })
    expect(screen.getByRole('alert')).toHaveTextContent('Connection lost')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '31')
    expect(screen.getByText("What you've uploaded so far is saved. You can continue from there.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Keep uploading' }))
    expect(transfer.resume).toHaveBeenCalledTimes(1)
    act(() => on().onResumed())
    expect(screen.getByText(/^Keep Hockia open/)).toBeInTheDocument()
    expect(steps()).toEqual(['started', 'cut', 'resumed'])
  })

  it('never says "saved" when nothing arrived', async () => {
    await begin()
    cut(0, { saved: 0, expired: false })
    expect(screen.queryByText(/is saved/)).toBeNull()
    expect(screen.getByText('Check your connection, then tap Keep uploading.')).toBeInTheDocument()
  })

  it('keeps the screen awake only while the file goes up', async () => {
    const release = vi.fn().mockResolvedValue(undefined)
    const request = vi.fn().mockResolvedValue({ released: false, release })
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
    try {
      await begin()
      expect(request).toHaveBeenCalledTimes(1)
      cut(0, { saved: 0, expired: false })
      expect(release).toHaveBeenCalledTimes(1)
      act(() => on().onResumed())
      await act(async () => {})
      expect(request).toHaveBeenCalledTimes(2)
      await act(async () => { on().onDone() })
      expect(release).toHaveBeenCalledTimes(2)
    } finally { Reflect.deleteProperty(navigator, 'wakeLock') }
  })

  it('an expired link begins again once, and says so', async () => {
    await begin()
    cut(0, { saved: 0, expired: true })
    expect(await screen.findByText('We had to start this upload again.')).toBeInTheDocument()
    await waitFor(() => expect(m.start).toHaveBeenCalledTimes(2))
    expect(deleted()).toEqual(['v1'])
    cut(1, { saved: 0, expired: true })
    expect(await screen.findByText('The upload was interrupted. Please try again.')).toBeInTheDocument()
    expect(m.start).toHaveBeenCalledTimes(2)
  })

  it('once it has arrived it can be closed, and the list hears when it is ready', async () => {
    await begin()
    vi.useFakeTimers()
    try {
      await act(async () => { on().onDone(); await vi.advanceTimersByTimeAsync(0) })
      expect(screen.getByText('Your video is uploaded')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      expect(props.onUploaded).toHaveBeenCalledWith('v1', expect.objectContaining({ kind: 'full_match' }))
      expect(deleted()).toEqual([])
      m.status.value = 'ready'
      await act(async () => { await vi.advanceTimersByTimeAsync(4100) })
      expect(props.onProcessed).toHaveBeenCalledTimes(1)
      expect(steps()).toEqual(['started', 'finished'])
    } finally { vi.useRealTimers() }
  })
})
