import { getImageUrl, getImageSrcSet, type ImageSize } from '@/lib/imageUrl'

/**
 * Photos already on screen, and photos warmed before anyone looks at them.
 *
 * Supabase renders a resized variant on its first request in each CDN region
 * (1 to 2 s measured in production, 2026-11-28) and serves it from the edge
 * after that (under 0.1 s). Two things follow:
 *
 * - A photo the grid already decoded should never be fetched again to show a
 *   placeholder: `rememberLoaded` keeps the exact URL the browser picked
 *   (`currentSrc`, so the srcset choice matches), and the Community preview
 *   paints it at once while the full-screen variant loads.
 * - A new upload should not leave its first viewer to pay the render:
 *   `warmUploadedPhoto` requests the variants the app shows, right after the
 *   upload, from the uploader's device.
 */

const loaded = new Map<string, string>()

/** The grid decoded `raw` from `currentSrc`. */
export function rememberLoaded(raw: string | null | undefined, currentSrc: string | null | undefined): void {
  if (!raw || !currentSrc) return
  loaded.set(raw, currentSrc)
}

/** The URL of a variant of `raw` already in the browser cache, if any. */
export function loadedVariant(raw: string | null | undefined): string | null {
  return raw ? loaded.get(raw) ?? null : null
}

const requested = new Set<string>()

/** Start downloading (and decoding) one URL once; best effort. `onDone` fires when it has loaded or failed. */
export function preloadUrl(src: string | null | undefined, onDone?: () => void): void {
  if (!src || typeof Image === 'undefined' || requested.has(src)) { onDone?.(); return }
  requested.add(src)
  const img = new Image()
  img.decoding = 'async'
  if (onDone) {
    img.onload = () => onDone()
    img.onerror = () => onDone()
  }
  img.src = src
  void img.decode?.().catch(() => undefined)
}

/** Download a stored photo at the size the app will show it. */
export function preloadPhoto(raw: string | null | undefined, size: ImageSize, onDone?: () => void): void {
  if (!raw) { onDone?.(); return }
  preloadUrl(getImageUrl(raw, size) ?? raw, onDone)
}

// ── Load ahead of the tap (founder request 2026-12-01) ───────────────────────
// A photo the browser has not seen costs one trip from the CDN to storage:
// 1.3 to 2.5 s to the first byte in production, the same for a resized photo
// and for a plain stored file (measured 2026-12-02), against 2 to 4 ms once
// it is in the browser. So while a member's card is on screen, the
// full-screen photo it opens on is downloaded in the background. Six at a
// time (one screen of cards in about one fetch; two at a time left most of
// the screen uncovered after six seconds, measured 2026-12-02), two on a
// connection the browser rates as 3g, never with data saver or on 2g, and
// bounded per visit.

const AHEAD_PARALLEL = 6
/** A connection the browser rates as 3g still loads ahead, two at a time. */
const AHEAD_PARALLEL_SLOW = 2
const AHEAD_MAX = 80
const aheadQueue: string[] = []
const aheadSeen = new Set<string>()
let aheadRunning = 0

type Connection = { saveData?: boolean; effectiveType?: string }
function connection(): Connection | undefined {
  return typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: Connection }).connection : undefined
}

/** How many photos may download at once; 0 = do not load ahead (data saver, 2g). */
function aheadParallel(): number {
  const c = connection()
  if (!c) return AHEAD_PARALLEL
  if (c.saveData || c.effectiveType === 'slow-2g' || c.effectiveType === '2g') return 0
  return c.effectiveType === '3g' ? AHEAD_PARALLEL_SLOW : AHEAD_PARALLEL
}

function pumpAhead(): void {
  const parallel = aheadParallel()
  while (aheadRunning < parallel && aheadQueue.length > 0) {
    const raw = aheadQueue.shift()!
    aheadRunning++
    preloadPhoto(raw, 'immersive', () => { aheadRunning--; pumpAhead() })
  }
}

/** Queue the full-screen photo of a card that is on screen. */
export function preloadAhead(raw: string | null | undefined): void {
  if (!raw || aheadSeen.has(raw) || aheadSeen.size >= AHEAD_MAX || aheadParallel() === 0) return
  aheadSeen.add(raw)
  aheadQueue.push(raw)
  pumpAhead()
}

/** Every variant the app shows for a member photo: grid tile (both srcset widths) and full screen. */
const PHOTO_SIZES: ImageSize[] = ['gallery', 'immersive']
/** A role cover shows on the featured card, the rails and the detail hero. */
const COVER_SIZES: ImageSize[] = ['feed-full']
/** Profile photos also show as avatars. */
const AVATAR_SIZES: ImageSize[] = ['avatar-sm', 'avatar-md', 'avatar-lg', 'avatar-xl', 'gallery', 'immersive']

function variantUrls(raw: string, sizes: ImageSize[]): string[] {
  const urls: string[] = []
  for (const size of sizes) {
    const set = getImageSrcSet(raw, size)
    if (set) urls.push(...set.split(',').map((part) => part.trim().split(' ')[0]))
    else {
      const one = getImageUrl(raw, size)
      // Not a Supabase storage URL: there is no render to warm.
      if (one && one !== raw) urls.push(one)
    }
  }
  return [...new Set(urls)]
}

/**
 * Ask Supabase for the variants of a photo that was just uploaded, so the
 * render happens now rather than on a member's first look. Fire and forget:
 * the responses are discarded and failures are ignored.
 */
export function warmUploadedPhoto(raw: string | null | undefined, kind: 'photo' | 'avatar' | 'cover' = 'photo'): void {
  if (!raw || typeof fetch === 'undefined') return
  const sizes = kind === 'avatar' ? AVATAR_SIZES : kind === 'cover' ? COVER_SIZES : PHOTO_SIZES
  for (const url of variantUrls(raw, sizes)) {
    void fetch(url, { mode: 'no-cors', credentials: 'omit' }).catch(() => undefined)
  }
}

/** Test hook. */
export function __resetImageWarm(): void {
  loaded.clear()
  requested.clear()
  aheadQueue.length = 0
  aheadSeen.clear()
  aheadRunning = 0
}
