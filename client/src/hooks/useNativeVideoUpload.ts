import { useState, useCallback, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { videoUploadLimitMessage } from '@/lib/uploadManager'
import { startResumableUpload, type ResumableUpload } from '@/lib/resumableUpload'
import { useKeepScreenAwake } from '@/hooks/useKeepScreenAwake'
import { tCommon } from '@/i18n/ns/common'

/**
 * useNativeVideoUpload — a profile video (highlight, full match) to Cloudflare
 * Stream:
 *   1. video-create-upload (Edge Fn) → { videoId, tusUploadUrl }.
 *   2. The bytes go straight to Cloudflare, never through our server. It
 *      pauses while the app is hidden, and after a lost connection continues
 *      from what had arrived (lib/resumableUpload.ts).
 *   3. `upload` answers with the id once everything has arrived. From there
 *      the member can leave: Cloudflare prepares it, its webhook flips
 *      player_videos.status, and we read that until it is ready.
 */

export type UploadPhase =
  | 'idle'
  | 'creating'      // asking the edge fn for an upload URL
  | 'uploading'     // pushing bytes to Cloudflare
  | 'cut'           // the connection was lost; resume() goes on
  | 'processing'    // everything arrived; Cloudflare is preparing it
  | 'ready'
  | 'error'         // cannot be resumed: back to the form

/** The product surface a video belongs to. See migration 20260709150000.
 *  highlight / full_match = recruitment evidence (player-only, Media tab)
 *  reel                   = Gallery video (gallery only)
 *  post                   = Home video post (feed only; uploaded via uploadManager) */
export type VideoKind = 'highlight' | 'full_match' | 'reel' | 'post'

interface UploadOptions {
  title: string
  description?: string
  visibility?: 'public' | 'recruiters'
  kind?: VideoKind
  /** Answer when it can be played (null if it failed), not when it has arrived. */
  waitUntilReady?: boolean
}

const MAX_BYTES = 1_073_741_824 // 1 GB
const ALLOWED = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']
const POLL_MS = 4000
const DURATION_WAIT_MS = 3000
const POLL_TIMEOUT_MS = 10 * 60 * 1000 // 10 min ceiling

/** The video's length, so the server holds only that much storage. Some phones
 *  cannot read it: then the server goes by the file's size. Never blocks. */
async function readDuration(file: File): Promise<number | undefined> {
  const { getVideoDuration } = await import('@/lib/imageOptimization')
  return Promise.race([
    getVideoDuration(file).catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), DURATION_WAIT_MS)),
  ])
}

async function createLink(file: File, opts: UploadOptions, durationSeconds: number | undefined) {
  const { data, error } = await supabase.functions.invoke('video-create-upload', {
    body: {
      title: opts.title,
      description: opts.description ?? null,
      visibility: opts.visibility ?? 'public',
      kind: opts.kind ?? 'highlight',
      fileSize: file.size,
      durationSeconds,
    },
  })
  if (error) throw error
  if (!data?.tusUploadUrl || !data?.videoId) throw new Error('No upload URL returned')
  return data as { videoId: string; tusUploadUrl: string }
}

/** A video that will never arrive: its row and what Cloudflare holds for it. Best effort. */
function forget(videoId: string) {
  void Promise.resolve(supabase.functions.invoke('video-delete', { body: { videoId } }))
    .then(({ error }) => { if (error) throw error })
    .catch((err) => logger.warn('[useNativeVideoUpload] unfinished video not removed', err))
}

/** One upload, from the tap to the last byte. */
interface Run {
  stopped: boolean
  videoId: string | null
  transfer: ResumableUpload | null
  /** Ends `upload()` with "nothing was uploaded". */
  giveUp: () => void
  track: (step: string) => void
}

/** What became of a video after it arrived. */
export type ProcessedResult = { videoId: string; status: 'ready' | 'errored' }

export function useNativeVideoUpload(onProcessed?: (result: ProcessedResult) => void) {
  const [phase, setPhase] = useState<UploadPhase>('idle')
  const [progress, setProgress] = useState(0) // 0..100
  /** Cut with something already kept by Cloudflare. */
  const [saved, setSaved] = useState(false)
  /** The link had expired and it began again by itself. */
  const [restarted, setRestarted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const runRef = useRef<Run | null>(null)
  const processedRef = useRef(onProcessed)
  useEffect(() => { processedRef.current = onProcessed })

  // Only while bytes are going: not when it is cut, and not while it is prepared.
  useKeepScreenAwake(phase === 'uploading')

  const reset = useCallback(() => {
    runRef.current = null
    setPhase('idle')
    setProgress(0)
    setSaved(false)
    setRestarted(false)
    setError(null)
  }, [])

  /** Until it is ready or fails. Goes on with the window closed, so the list can update. */
  const watch = useCallback(async (run: Run, videoId: string): Promise<'ready' | 'errored' | 'slow'> => {
    const startedAt = Date.now()
    while (Date.now() - startedAt < POLL_TIMEOUT_MS) {
      await new Promise((r) => setTimeout(r, POLL_MS))
      const { data: row } = await supabase.from('player_videos').select('status').eq('id', videoId).maybeSingle()
      const status = (row as { status?: string } | null)?.status
      if (status !== 'ready' && status !== 'errored') continue
      if (status === 'errored') run.track('failed')
      if (runRef.current === run) {
        if (status === 'errored') setError(tCommon('upload.errors.processingFailed'))
        setPhase(status === 'ready' ? 'ready' : 'error')
      }
      processedRef.current?.({ videoId, status })
      return status
    }
    return 'slow'
  }, [])

  const upload = useCallback(async (file: File, opts: UploadOptions): Promise<string | null> => {
    reset()
    const fail = (message: string) => { setError(message); setPhase('error'); return null }

    // ── Client-side guardrails (the edge fn + Cloudflare enforce too) ──
    if (!ALLOWED.includes(file.type)) return fail(tCommon('upload.errors.nativeType'))
    if (file.size > MAX_BYTES) return fail(tCommon('upload.errors.nativeTooLarge'))

    const kind = opts.kind ?? 'highlight'
    const run: Run = {
      stopped: false,
      videoId: null,
      transfer: null,
      giveUp: () => {},
      // Counts and the rounded size only: never the title or the file's name.
      track: (step) => trackDbEvent('profile_video_upload', 'video', run.videoId ?? undefined, {
        step, kind, ...(step === 'started' || step === 'finished' ? { mb: Math.max(1, Math.round(file.size / 1024 / 1024)) } : {}),
      }),
    }
    runRef.current = run
    setPhase('creating')
    const durationSeconds = await readDuration(file).catch(() => undefined)

    // Twice at most: a link that expired is asked for again, once.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (run.stopped) return null
      let link: { videoId: string; tusUploadUrl: string }
      try {
        link = await createLink(file, opts, durationSeconds)
      } catch (err) {
        logger.error('[useNativeVideoUpload] create-upload failed', err)
        if (run.stopped) return null
        const status = (err as { context?: { status?: number } } | null)?.context?.status
        return fail(status === 429 ? videoUploadLimitMessage() : tCommon('upload.errors.couldNotStart'))
      }
      if (run.stopped) { forget(link.videoId); return null }
      run.videoId = link.videoId
      run.track(attempt ? 'restarted' : 'started')
      setProgress(0)
      setPhase('uploading')

      const result = await new Promise<'sent' | 'expired' | 'stopped'>((resolve) => {
        run.giveUp = () => resolve('stopped')
        let wasCut = false
        run.transfer = startResumableUpload(file, link.tusUploadUrl, {
          // 99 until Cloudflare confirms the last piece.
          onProgress: (sent, total) => setProgress(Math.min(99, Math.floor((sent / total) * 100))),
          onPaused: () => run.track('left'),
          onResumed: () => { if (wasCut) run.track('resumed'); wasCut = false; setPhase('uploading') },
          onCut: (cut, err) => {
            logger.warn('[useNativeVideoUpload] upload cut', err)
            if (cut.expired) { resolve('expired'); return }
            wasCut = true
            run.track('cut')
            setSaved(cut.saved > 0)
            setProgress(Math.floor((cut.saved / file.size) * 100))
            setPhase('cut')
          },
          onDone: () => resolve('sent'),
        })
      })
      run.transfer = null
      if (result === 'stopped') return null
      if (result === 'sent') {
        run.track('finished')
        setProgress(100)
        setPhase('processing')
        const prepared = watch(run, link.videoId)
        if (opts.waitUntilReady && (await prepared) === 'errored') return null
        return link.videoId
      }
      forget(link.videoId)
      setRestarted(true)
    }
    return fail(tCommon('upload.errors.interrupted'))
  }, [reset, watch])

  const resume = useCallback(() => runRef.current?.transfer?.resume(), [])

  /** The member said stop: nothing of it stays. */
  const stop = useCallback(() => {
    const run = runRef.current
    if (!run || run.stopped) return
    run.stopped = true
    run.transfer?.stop()
    if (run.videoId) { run.track('stopped'); forget(run.videoId) }
    run.giveUp()
    reset()
  }, [reset])

  return { phase, progress, saved, restarted, error, upload, resume, stop, reset }
}
