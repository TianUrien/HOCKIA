import { Workbox } from 'workbox-window'
import * as Sentry from '@sentry/react'
import { logger } from '@/lib/logger'
import { isStaleChunkMessage } from '@/lib/sentryFilters'

/**
 * Service-worker registration and update flow (onboarding QA 2026-10-04).
 *
 * Rule: the page NEVER reloads on its own on the web. A freshly deployed build
 * installs as a WAITING service worker (vite.config.ts: registerType 'prompt',
 * workbox skipWaiting false) and the old one keeps serving the running page
 * and its lazy chunks. When a new version is waiting we show "A new version of
 * HOCKIA is ready" with a Reload button; only that tap applies the update
 * (SKIP_WAITING) and reloads once the new worker controls the page.
 *
 * A waiting worker left from an earlier visit is reported again on the next
 * load (workbox-window's `wasWaitingBeforeRegister`), so a first load after a
 * deploy shows the prompt instead of serving old code indefinitely. Update
 * checks run on load, every 15 minutes while visible, and on return to the tab.
 *
 * Exception (founder ruling 2026-10-10): a SIGNED-OUT visitor who has just
 * arrived on Home / Sign up / Log in and typed nothing gets the waiting
 * version applied silently (see `canApplySilently`). Nothing can be lost
 * there, and a returning visitor from Instagram should see today's page,
 * not a stale copy with an update prompt on top.
 *
 * Signed in (2026-11-25): a member who ignores the prompt used to stay on the
 * old build. A waiting version is now also applied at the next safe moment:
 * a move to another screen, or a return to the app after a while away, with
 * nothing typed on the page (`applyPendingUpdate`). The prompt still covers
 * the screen the member is on, so nothing reloads under someone reading or
 * typing.
 *
 * Native (Capacitor) keeps its previous behaviour: the bundle only changes
 * with a store build, so a waiting worker is applied straight away (no prompt).
 */

export const SW_URL = '/sw.js'
const UPDATE_INTERVAL_MS = 15 * 60 * 1000

/** The subset of workbox-window's Workbox this module uses (injectable for tests). */
export interface WorkboxLike {
  addEventListener(type: 'waiting' | 'controlling', listener: (event: { isUpdate?: boolean; isExternal?: boolean }) => void): void
  register(options?: { immediate?: boolean }): Promise<ServiceWorkerRegistration | undefined>
  messageSkipWaiting(): void
}

export interface ServiceWorkerUpdateOptions {
  isNative: boolean
  /** Show the update prompt. `apply` is wired to its Reload button. */
  showPrompt: (apply: () => void) => void
  reload?: () => void
  createWorkbox?: () => WorkboxLike
  doc?: Document
  /** True when applying right now cannot lose anything (signed-out arrival,
   *  nothing typed). Checked when a waiting version is found. */
  canApplySilently?: () => boolean
}

/** Pages a signed-out visitor arrives on, where a silent update is safe. */
const SILENT_UPDATE_PATHS = new Set(['/', '/signup', '/signin'])
/** Only right after arrival — never under someone who is reading. */
const SILENT_UPDATE_WINDOW_MS = 10_000

/** Default `canApplySilently` for the web build. */
/** A return to the app after at least this long away may apply a waiting version. */
export const AWAY_BEFORE_APPLY_MS = 2 * 60 * 1000
/** A version found this soon after such a return is applied as part of it. */
export const RETURN_APPLY_WINDOW_MS = 60 * 1000
/** An update still installing after this long is reported to Sentry (once). */
export const STUCK_INSTALL_MS = 5 * 60 * 1000

/** True when the page holds typed text or a focused field (a reload would lose it). */
export function hasUnsavedInput(doc: Document): boolean {
  const active = doc.activeElement
  if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || (active as HTMLElement).isContentEditable)) return true
  return Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')).some(
    (field) => field.type !== 'hidden' && field.type !== 'checkbox' && field.type !== 'radio' && field.value.trim() !== '',
  )
}

let pendingApply: (() => void) | null = null

/**
 * Applies a version that is waiting behind the prompt, when nothing on the
 * page can be lost. Called on a move to another screen (UpdateOnNavigate) and
 * on a return to the app. Returns true when the update was applied.
 */
export function applyPendingUpdate(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!pendingApply || !doc || hasUnsavedInput(doc)) return false
  const apply = pendingApply
  pendingApply = null
  logger.info('[PWA] New version waiting — applying at a safe moment')
  apply()
  return true
}

/** Test helper: forget a pending update between cases. */
export function resetPendingUpdateForTests(): void {
  pendingApply = null
}

export function isSafeSilentUpdate({
  signedIn,
  path,
  sinceLoadMs,
  doc,
}: {
  signedIn: boolean
  path: string
  sinceLoadMs: number
  doc: Document
}): boolean {
  if (signedIn || !SILENT_UPDATE_PATHS.has(path) || sinceLoadMs > SILENT_UPDATE_WINDOW_MS) return false
  return !hasUnsavedInput(doc)
}

/**
 * Registers the service worker and wires the prompt-based update flow.
 * Returns the Workbox instance (or null when service workers are unavailable).
 */
export function registerServiceWorker({
  isNative,
  showPrompt,
  reload = () => window.location.reload(),
  createWorkbox = () => new Workbox(SW_URL, { scope: '/' }) as unknown as WorkboxLike,
  doc = typeof document !== 'undefined' ? document : undefined,
  canApplySilently = () => false,
}: ServiceWorkerUpdateOptions): WorkboxLike | null {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null

  const wb = createWorkbox()
  // Only a Reload tap in THIS tab (or the native auto-apply) may reload it.
  let applyRequested = false
  // When the member came back after a while away. The update check runs on
  // that return, so the new version is usually found a moment AFTER it: a
  // version that turns up shortly after a return is applied too.
  let returnedFromAwayAt = 0

  const apply = () => {
    applyRequested = true
    wb.messageSkipWaiting()
  }

  wb.addEventListener('waiting', () => {
    if (isNative) {
      logger.info('[PWA] New version waiting — applying (native)')
      apply()
      return
    }
    if (canApplySilently()) {
      logger.info('[PWA] New version waiting — applying (signed-out arrival)')
      apply()
      return
    }
    if (returnedFromAwayAt && Date.now() - returnedFromAwayAt < RETURN_APPLY_WINDOW_MS && doc && !hasUnsavedInput(doc)) {
      logger.info('[PWA] New version waiting — applying (back after a while away)')
      apply()
      return
    }
    logger.info('[PWA] New version waiting — prompt shown')
    pendingApply = apply
    showPrompt(apply)
  })

  wb.addEventListener('controlling', (event) => {
    if (applyRequested) {
      reload()
      return
    }
    // Another tab applied the update: this page still runs the old build, so
    // offer the reload instead of doing it.
    if (event.isUpdate) showPrompt(() => reload())
  })

  wb.register({ immediate: true })
    .then((registration) => {
      if (!registration) return
      const check = () => registration.update().catch((err) => logger.error('[PWA] Update check failed:', err))
      watchForStuckInstall(registration)
      check()
      let intervalId: ReturnType<typeof setInterval> | null = null
      const start = () => {
        if (!intervalId) intervalId = setInterval(check, UPDATE_INTERVAL_MS)
      }
      const stop = () => {
        if (intervalId) clearInterval(intervalId)
        intervalId = null
      }
      let hiddenAt = 0
      doc?.addEventListener('visibilitychange', () => {
        if (doc.hidden) {
          hiddenAt = Date.now()
          stop()
        } else {
          if (hiddenAt && Date.now() - hiddenAt >= AWAY_BEFORE_APPLY_MS) {
            returnedFromAwayAt = Date.now()
            applyPendingUpdate(doc)
          }
          check()
          start()
        }
      })
      start()
    })
    .catch((err) => logger.error('[PWA] Service Worker registration failed:', err))

  return wb
}

let stuckReported = false

/**
 * Reports (once per page) a new version that keeps installing for minutes: the
 * precache download stalls and members stay on the old build without anyone
 * knowing (staging 2026-11-25: a worker sat in "installing" for hours).
 */
export function watchForStuckInstall(registration: ServiceWorkerRegistration, timeoutMs = STUCK_INSTALL_MS): void {
  const watch = (sw: ServiceWorker | null) => {
    if (!sw) return
    setTimeout(() => {
      if (stuckReported || sw.state !== 'installing') return
      stuckReported = true
      Sentry.captureMessage('[PWA] New version still installing after 5 minutes', {
        level: 'warning',
        tags: { area: 'service-worker' },
        extra: { online: typeof navigator !== 'undefined' ? navigator.onLine : undefined },
      })
    }, timeoutMs)
  }
  watch(registration.installing)
  registration.addEventListener('updatefound', () => watch(registration.installing))
}

/** Shared with lazyWithRetry: when the last automatic recovery started (ms). */
export const STALE_CHUNK_KEY = 'chunk-reload'

/** A second recovery inside this window means the reload didn't help: stop
 *  there instead of looping. Outside it, a later deploy in the same tab
 *  recovers again (the old "once per tab session" guard left every later
 *  deploy on "Something went wrong", prod 2026-10-30). */
export const STALE_RETRY_WINDOW_MS = 60_000

let recovering = false

/** True once a recovery has started; the page reloads at its end. */
export function isStaleChunkRecoveryRunning(): boolean {
  return recovering
}

let backgroundImports = 0

/** True while `importInBackground` waits: a failed download then must not reload a page that works. */
export function isBackgroundImportRunning(): boolean {
  return backgroundImports > 0
}

/** An import nobody asked for yet. If it fails the caller hears about it and nothing else happens. */
export async function importInBackground<T>(load: () => Promise<T>): Promise<T> {
  backgroundImports += 1
  try { return await load() } finally { backgroundImports -= 1 }
}

/** Claims an automatic recovery unless one started within the retry window. */
export function claimStaleChunkRecovery(now = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(STALE_CHUNK_KEY))
    if (last && now - last < STALE_RETRY_WINDOW_MS) return false
    sessionStorage.setItem(STALE_CHUNK_KEY, String(now))
  } catch { /* storage blocked: still recover */ }
  return true
}

/**
 * A plain `import()` outside lazyWithRetry (a hook, a sheet's React.lazy, a
 * library loaded on demand) that hits a chunk a newer release replaced ends
 * as an unhandled rejection: no reload, and Sentry counts a crashed session
 * (JAVASCRIPT-REACT-7J, prod 2026-11-27: an iPhone on yesterday's build
 * opening /home). Run the same one-time recovery as lazyWithRetry. Returns
 * true when the rejection was a stale chunk this handler took over.
 */
export function handleStaleChunkRejection(
  event: Pick<PromiseRejectionEvent, 'reason' | 'preventDefault'>,
  recover: () => Promise<unknown> = recoverFromStaleChunk,
): boolean {
  const reason = event.reason as { message?: unknown } | string | null | undefined
  const message = typeof reason === 'string' ? reason : typeof reason?.message === 'string' ? reason.message : ''
  if (!isStaleChunkMessage(message)) return false
  // A recovery already runs (lazyWithRetry or vite:preloadError): the page
  // reloads at its end, so this failure is part of the same stale shell.
  if (isStaleChunkRecoveryRunning()) { event.preventDefault(); return true }
  // Retried within the window: let it surface, the reload did not help.
  if (!claimStaleChunkRecovery()) return false
  event.preventDefault()
  void recover()
  return true
}

function waitForWaiting(reg: ServiceWorkerRegistration, timeoutMs: number): Promise<ServiceWorker | null> {
  if (reg.waiting) return Promise.resolve(reg.waiting)
  // The update check is over and nothing is installing: there is no newer
  // version to wait for, so the caller does not sit out the whole timeout.
  if (!reg.installing) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(reg.waiting ?? null), timeoutMs)
    const watch = (sw: ServiceWorker | null) => {
      sw?.addEventListener('statechange', () => {
        if (sw.state === 'installed') { clearTimeout(timer); resolve(reg.waiting ?? sw) }
        if (sw.state === 'redundant') { clearTimeout(timer); resolve(reg.waiting ?? null) }
      })
    }
    watch(reg.installing)
    reg.addEventListener('updatefound', () => watch(reg.installing))
  })
}

/**
 * A lazy chunk failed to load because a newer release replaced it (prod,
 * 2026-10-18: /admin showed "Something went wrong"). A plain reload is not
 * enough: the old service worker keeps serving the old shell, whose chunks
 * are gone. So: fetch the new worker, activate it, then reload. The page is
 * already broken here, so applying the update cannot lose anything — the
 * "never reload on its own" rule above is about working pages.
 *
 * The new version is ~3 MB to download. Waiting only 8 seconds for it gave up
 * on slow connections: the page reloaded into the same old shell, failed
 * again and showed the error screen (JAVASCRIPT-REACT-CV, 2026-12-07). The
 * wait now lasts as long as a version is really installing.
 *
 * `requireUpdate`: reload only if a new version was activated. The error
 * screen uses it to reload on its own without ever looping on an old shell.
 * Returns true when the page was reloaded.
 */
export const STALE_INSTALL_WAIT_MS = 60_000

export async function recoverFromStaleChunk({
  reload = () => window.location.reload(),
  timeoutMs = STALE_INSTALL_WAIT_MS,
  requireUpdate = false,
}: { reload?: () => void; timeoutMs?: number; requireUpdate?: boolean } = {}): Promise<boolean> {
  recovering = true
  let activated = false
  try {
    const reg = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
    if (reg) {
      await reg.update().catch(() => { /* offline: the reload below still runs */ })
      const waiting = await waitForWaiting(reg, timeoutMs)
      if (waiting) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3000)
          navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timer); resolve() }, { once: true })
          waiting.postMessage({ type: 'SKIP_WAITING' })
        })
        activated = true
      }
    }
  } catch (err) {
    logger.warn('[PWA] stale-chunk recovery could not update the worker', err)
  }
  if (requireUpdate && !activated) {
    recovering = false
    return false
  }
  reload()
  return true
}
