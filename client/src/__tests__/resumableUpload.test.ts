import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Opts { uploadUrl: string; chunkSize: number; onProgress: (s: number, t: number) => void; onChunkComplete: (c: number, a: number) => void; onError: (e: Error) => void; onSuccess: () => void }
interface Fake { opts: Opts; start: () => void; abort: (end?: boolean) => Promise<void> }
const made = vi.hoisted(() => [] as unknown[]) as Fake[]
vi.mock('tus-js-client', () => ({
  Upload: class {
    opts: Opts
    start = vi.fn()
    abort = vi.fn().mockResolvedValue(undefined)
    constructor(_file: File, opts: Opts) { this.opts = opts; made.push(this as unknown as Fake) }
  },
}))

import { startResumableUpload, uploadPieceBytes } from '@/lib/resumableUpload'

const MIB = 1024 * 1024
const file = new File(['0123456789'], 'match.mp4', { type: 'video/mp4' })
const page = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const lost = (method: string, status: number, body = '') => Object.assign(new Error('lost'), { originalRequest: { getMethod: () => method }, originalResponse: status ? { getStatus: () => status, getBody: () => body } : null })
const start = async () => {
  const on = { onProgress: vi.fn(), onPaused: vi.fn(), onResumed: vi.fn(), onCut: vi.fn(), onDone: vi.fn() }
  const upload = startResumableUpload(file, 'https://upload.test/1', on)
  await vi.waitFor(() => expect(made.length).toBeGreaterThan(0))
  return { on, upload }
}

beforeEach(() => { made.length = 0; Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }) })

describe('the pieces', () => {
  it('are what Cloudflare takes: 5 MiB or more, a multiple of 256 KiB', () => {
    expect(uploadPieceBytes(20 * MIB)).toBe(5_242_880)
    expect(uploadPieceBytes(1024 * MIB)).toBe(10_485_760)
    expect(uploadPieceBytes(1024 * MIB) % (256 * 1024)).toBe(0)
  })
})

describe('leaving the app', () => {
  it('pauses, and goes on by itself on the same link', async () => {
    const { on, upload } = await start()
    page('hidden')
    expect(made[0].abort).toHaveBeenCalledWith(false)
    expect(on.onPaused).toHaveBeenCalledTimes(1)
    // What the cut request says afterwards does not count.
    made[0].opts.onError(lost('PATCH', 0))
    expect(on.onCut).not.toHaveBeenCalled()
    page('visible')
    await vi.waitFor(() => expect(made).toHaveLength(2))
    expect(made[1].opts.uploadUrl).toBe('https://upload.test/1')
    expect(on.onResumed).toHaveBeenCalledTimes(1)
    made[1].opts.onSuccess()
    expect(on.onDone).toHaveBeenCalledTimes(1)
    page('hidden'); page('visible')
    expect(made).toHaveLength(2)
    upload.stop()
  })
})

describe('a lost connection', () => {
  it('says what was kept, and goes on when asked or when the phone is online again', async () => {
    const { on, upload } = await start()
    made[0].opts.onChunkComplete(6, 6)
    made[0].opts.onError(lost('PATCH', 0))
    expect(on.onCut).toHaveBeenCalledWith({ saved: 6, expired: false }, expect.any(Error))
    upload.resume()
    await vi.waitFor(() => expect(made).toHaveLength(2))
    made[1].opts.onError(lost('HEAD', 0))
    expect(on.onCut).toHaveBeenLastCalledWith({ saved: 6, expired: false }, expect.any(Error))
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(made).toHaveLength(3))
    upload.stop()
    expect(made[2].abort).toHaveBeenCalledWith(true)
    window.dispatchEvent(new Event('online'))
    expect(made).toHaveLength(3)
  })

  it('goes on when the connection came back while the app was hidden, and only if it did', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { upload } = await start()
    made[0].opts.onError(lost('PATCH', 0))
    page('hidden'); page('visible')
    expect(made).toHaveLength(1)
    page('hidden')
    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    expect(made).toHaveLength(1)
    page('visible')
    await vi.waitFor(() => expect(made).toHaveLength(2))
    upload.stop()
    online.mockRestore()
  })

  it('tells an expired link from a bad connection', async () => {
    const ended = '{"errors":[{"code":10017,"message":"Expiration for upload"}]}'
    for (const [status, method, expired, body] of [[404, 'HEAD', true], [400, 'HEAD', true], [429, 'HEAD', false], [503, 'HEAD', false], [404, 'PATCH', true], [400, 'PATCH', true, ended], [400, 'PATCH', false, 'bad piece'], [409, 'PATCH', false], [500, 'PATCH', false, ended]] as const) {
      made.length = 0
      const { on, upload } = await start()
      made[0].opts.onError(lost(method, status, body))
      expect(on.onCut).toHaveBeenCalledWith({ saved: 0, expired }, expect.any(Error))
      upload.stop()
    }
  })
})
