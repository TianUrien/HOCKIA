/**
 * One video on its way to Cloudflare Stream (tus). The Home composer
 * (uploadManager) and the profile upload (useNativeVideoUpload) both use it,
 * so there is one place that pauses and resumes.
 *
 * A phone that leaves the app cuts the upload: it pauses when the page hides
 * and goes on when it shows again. After the automatic retries fail it is
 * "cut": `resume()` continues from what Cloudflare already has, and so does
 * the phone getting its connection back, also while the app was hidden (someone
 * went to Settings to turn the Wi-Fi on).
 */
import type { DetailedError, Upload } from 'tus-js-client'

const MIB = 1024 * 1024
const RETRY_DELAYS = [0, 3000, 6000, 12000]

/**
 * What arrives is kept piece by piece, so a small piece loses little when the
 * connection drops. Cloudflare takes 5 MiB or more, one size for the whole
 * upload; large files use 10 so 1 GB stays near a hundred requests.
 */
export const uploadPieceBytes = (fileBytes: number): number => (fileBytes > 250 * MIB ? 10 : 5) * MIB

export interface UploadCut {
  /** Bytes Cloudflare has confirmed. 0: nothing to continue from. */
  saved: number
  /** The link no longer works: a new one is needed. */
  expired: boolean
}

interface Handlers {
  onProgress: (sent: number, total: number) => void
  onPaused?: () => void
  onResumed?: () => void
  onCut: (cut: UploadCut, error: Error) => void
  onDone: () => void
}

export interface ResumableUpload {
  pause: () => void
  resume: () => void
  /** For good. Cloudflare drops what it had. */
  stop: () => void
}

interface Live { state: () => 'running' | 'paused' | 'cut' | 'over'; pause: () => void; resume: () => void }
const live = new Set<Live>()
let bound = false

function bindPage() {
  if (bound || typeof document === 'undefined') return
  bound = true
  document.addEventListener('visibilitychange', () => {
    for (const one of live) {
      if (document.visibilityState === 'hidden' && one.state() === 'running') one.pause()
      else if (document.visibilityState === 'visible' && (one.state() === 'paused' || (one.state() === 'cut' && navigator.onLine))) one.resume()
    }
  })
  window.addEventListener('online', () => {
    for (const one of live) if (one.state() === 'cut' && document.visibilityState === 'visible') one.resume()
  })
}

/**
 * The link no longer works, so what had arrived is lost and "saved" would not
 * be true. Asking where the upload was: any refusal but "busy" or "too many".
 * Sending a piece: gone (404, 410), or Cloudflare's own "Expiration for
 * upload" (400, code 10017; measured on staging, 2026-12-28).
 */
function linkIsGone(error: Error): boolean {
  const { originalRequest, originalResponse } = error as Partial<DetailedError>
  const status = originalResponse?.getStatus() ?? 0
  if (originalRequest?.getMethod() === 'HEAD') return status >= 400 && status < 500 && status !== 409 && status !== 423 && status !== 429
  return status === 404 || status === 410 || (status === 400 && /\b10017\b|expiration for upload/i.test(originalResponse?.getBody() ?? ''))
}

export function startResumableUpload(file: File, uploadUrl: string, on: Handlers): ResumableUpload {
  bindPage()
  let state: 'running' | 'paused' | 'cut' | 'over' = 'running'
  let tus: Upload | null = null
  let saved = 0
  /** Each run is a fresh Upload on the same link: it asks Cloudflare where to continue, with all its retries again. */
  let runId = 0

  const over = () => { state = 'over'; live.delete(self) }
  const run = async () => {
    const mine = ++runId
    const { Upload } = await import('tus-js-client')
    if (mine !== runId || state !== 'running') return
    tus = new Upload(file, {
      uploadUrl,
      chunkSize: uploadPieceBytes(file.size),
      retryDelays: RETRY_DELAYS,
      metadata: { filename: file.name, filetype: file.type },
      onProgress: (sent, total) => { if (mine === runId && state === 'running') on.onProgress(sent, total) },
      onChunkComplete: (_size, accepted) => { saved = Math.max(saved, accepted) },
      onError: (error) => {
        if (mine !== runId || state !== 'running') return
        const expired = linkIsGone(error)
        if (expired) over()
        else state = 'cut'
        on.onCut({ saved, expired }, error)
      },
      onSuccess: () => {
        if (mine !== runId || state === 'over') return
        over()
        on.onDone()
      },
    })
    tus.start()
  }
  const failed = (error: unknown) => {
    // The library itself did not load: the same as a lost connection.
    if (state !== 'running') return
    state = 'cut'
    on.onCut({ saved, expired: false }, error instanceof Error ? error : new Error(String(error)))
  }

  const self: Live & ResumableUpload = {
    state: () => state,
    pause: () => {
      if (state !== 'running') return
      state = 'paused'
      runId++
      void tus?.abort(false)
      on.onPaused?.()
    },
    resume: () => {
      if (state !== 'paused' && state !== 'cut') return
      state = 'running'
      on.onResumed?.()
      run().catch(failed)
    },
    stop: () => {
      if (state === 'over') return
      over()
      runId++
      // Best effort: the link expires on its own.
      tus?.abort(true).catch(() => {})
    },
  }
  live.add(self)
  // Started while the page is hidden (the link took a while): wait for it.
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { state = 'paused'; on.onPaused?.() } else run().catch(failed)
  return self
}
