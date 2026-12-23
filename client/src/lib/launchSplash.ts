import { Capacitor, registerPlugin } from '@capacitor/core'
import { SplashScreen } from '@capacitor/splash-screen'
import { setStatusBarForBackground } from './nativeUi'

/**
 * Native launch-splash hand-off.
 *
 * capacitor.config.ts sets `launchAutoHide: false`, so the native artwork
 * (01-E · First run — Violet editorial) stays on screen for exactly as long as
 * the app genuinely needs to boot — until the web app has PAINTED its first
 * frame — and not one fixed millisecond longer. Two callers report readiness:
 *
 *  - NativeLaunchSplash: when its (identical) artwork has decoded, so the
 *    native → web hand-off is pixel-continuous.
 *  - RootApp: when React's first commit rendered a real destination directly
 *    (no in-app splash in the tree), so there is nothing to wait for.
 *
 * `hideNativeSplash` is idempotent; on the web it is a no-op.
 *
 * The failsafe is NOT a delay: it only fires if neither caller reported within
 * a generous bound (a broken image, a thrown render), so a user can never be
 * trapped behind the native splash. On a healthy launch it never fires.
 */
const FAILSAFE_MS = 4000

/** The in-app splash artwork — same file NativeLaunchSplash renders. */
export const LAUNCH_ARTWORK_URL = '/native/launch-editorial.webp'

/** Android: the system icon's own drawing, shown at the same size and place. */
export const LAUNCH_MARK_URL = '/native/launch-mark.webp'
export const LAUNCH_MARK_BOX = { left: 'calc(50% - 144px)', top: 'calc(50% + var(--launch-shift, 0px) - 144px)', width: 288, height: 288 }

export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android'

/**
 * Android's launch is one mark that stays put: the system icon, then the same
 * mark in the app, where the name and the line join it (UX lead, 2026-12-17).
 * They wait this long after the hand-over, so a normal start goes from the mark
 * straight to the first screen; the name is only for slow ones.
 */
export const LAUNCH_NAME_WAIT_MS = 500
export const LAUNCH_NAME_FADE_MS = 200

/** When the name starts to fade in; null while the system icon is still up. */
let nameStartsAt: number | null = null
const nameListeners = new Set<() => void>()

function setNameStart(at: number): void {
  nameStartsAt = at
  nameListeners.forEach((l) => l())
}

export const getLaunchNameStart = (): number | null => nameStartsAt
export function onLaunchNameStart(listener: () => void): () => void {
  nameListeners.add(listener)
  return () => { nameListeners.delete(listener) }
}

let warmed: HTMLImageElement | null = null

/**
 * Fetch AND decode the in-app splash artwork before React mounts, so that
 * when NativeLaunchSplash renders, its <img> resolves from the image cache
 * already decoded and paints on its first frame. Without this, a slow
 * device can show the splash's background colour for a frame between the
 * native layer going away and the bitmap landing (seen once on an API 36
 * emulator with software rendering). Web: no-op. Failures are ignored —
 * NativeLaunchSplash still waits for its own decode() before releasing.
 */
export function warmLaunchArtwork(): void {
  if (warmed || !Capacitor.isNativePlatform() || typeof Image === 'undefined') return
  const img = new Image()
  img.decoding = 'sync'
  img.src = isAndroidApp() ? LAUNCH_MARK_URL : LAUNCH_ARTWORK_URL
  if (typeof img.decode === 'function') img.decode().catch(() => { /* handled by the splash itself */ })
  warmed = img // keep a reference so the cache entry is not evicted before use
}

/**
 * The launch canvas (rebrand 2026-10-25: the 1170×2532 splash is the flat
 * #fbfafd canvas with the ink lockup; the violet editorial artwork before it
 * ended in #7b39ec). Used as the page canvas while the launch artwork is up.
 */
export const LAUNCH_CANVAS_COLOR = '#fbfafd'

/**
 * Launch canvas (white home-indicator strip fix, iOS 1.3.17).
 *
 * The iOS WKWebView runs with `ios.contentInset: 'automatic'`, so the scroll
 * view can inset the web layout viewport by the safe area. The in-app splash is
 * `position: fixed; inset: 0` — it fills the LAYOUT viewport, not the screen —
 * and whatever lies outside it (the home-indicator band) shows the page canvas:
 * WebKit paints the scroll view with the document's background colour, which
 * globals.css sets to #ffffff. Result: a white strip under the artwork until
 * the inset settles and the fixed layer grows to the full display.
 *
 * Fix: while the launch artwork is (or is about to be) on screen, the canvas
 * itself — html AND body, inline so it beats globals.css — is the artwork's
 * bottom colour. Any band outside the fixed layer is then the same violet as
 * the artwork's last row, so no white can show and nothing visibly shifts when
 * the layer resizes. Ref-counted holders:
 *  - the boot paint (main.tsx, before React's first frame), released by
 *    LaunchSplashController on the first commit;
 *  - each mounted NativeLaunchSplash, released on unmount.
 * When the last holder lets go, the inline colours are removed and the app's
 * own white canvas is back. Web: no-op (the browser owns its chrome).
 */
let canvasHolders = 0

function applyLaunchCanvas(on: boolean): void {
  if (typeof document === 'undefined') return
  for (const el of [document.documentElement, document.body]) {
    if (!el) continue
    if (on) el.style.setProperty('background-color', LAUNCH_CANVAS_COLOR)
    else el.style.removeProperty('background-color')
  }
  // Tablets: the sides around the phone-width page follow.
  if (isAndroidApp()) void LaunchIcon.canvas({ on }).catch(() => { /* older build */ })
  else if (Capacitor.getPlatform() === 'ios') void AppSurface.canvas({ on }).catch(() => { /* older build */ })
}

/** Take a hold on the violet launch canvas. Returns the matching release. */
export function holdLaunchCanvas(): () => void {
  if (!Capacitor.isNativePlatform()) return () => {}
  canvasHolders += 1
  if (canvasHolders === 1) applyLaunchCanvas(true)
  let released = false
  return () => {
    if (released) return
    released = true
    canvasHolders = Math.max(0, canvasHolders - 1)
    if (canvasHolders === 0) applyLaunchCanvas(false)
  }
}

let releaseBootCanvas: (() => void) | null = null

/** Boot: paint the launch canvas before React renders anything (main.tsx). */
export function paintBootLaunchCanvas(): void {
  if (releaseBootCanvas) return
  releaseBootCanvas = holdLaunchCanvas()
}

/** First commit happened: drop the boot hold (a mounted splash keeps its own). */
export function releaseBootLaunchCanvas(): void {
  releaseBootCanvas?.()
  releaseBootCanvas = null
}

/** Android: LaunchIntro says whether it plays before anything shows under the icon. */
let introDecided: () => void = () => {}
let introDecision = new Promise<void>((resolve) => { introDecided = resolve })
const INTRO_DECISION_MAX_MS = 500

export function reportIntroDecided(): void {
  introDecided()
}

/**
 * iOS: the launch artwork stays until the intro has its first frame on screen
 * (or knows it will not play). Measured 2026-12-18 on a fresh install: the
 * artwork went at 0.7 s and the clip's first frame came at 1.2 s, so the eye
 * saw half a second of empty canvas between the logo and the streak.
 */
const INTRO_READY_MAX_MS = 1500
/**
 * The build the intro last ran its decision on. Launches of that same build
 * have seen the intro, so the artwork goes without waiting for the decision
 * (getAppVersion takes 30 to 170 ms): only a new install or a new build holds.
 */
export const INTRO_BUILD_KEY = 'hockia-splash-intro-build'
// Per-commit id: a native-only rebuild of the same commit keeps it, so its first launch may show the old blank once (accepted, UX lead 2026-12-18).
const currentBuild = (): string => import.meta.env.VITE_SENTRY_RELEASE ?? ''
export function rememberIntroBuild(): void {
  const build = currentBuild()
  if (!build || build === 'dev') return
  try { localStorage.setItem(INTRO_BUILD_KEY, build) } catch { /* private mode */ }
}
function introMayPlay(): boolean {
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  } catch { /* no matchMedia: assume motion */ }
  const build = currentBuild()
  if (!build || build === 'dev') return true
  try { return localStorage.getItem(INTRO_BUILD_KEY) !== build } catch { return true }
}
let introIsReady = false
let onIntroReady: (() => void) | null = null
export function reportIntroReady(): void {
  introIsReady = true
  const go = onIntroReady
  onIntroReady = null
  go?.()
}
/** Runs `go` once the intro is ready, or after INTRO_READY_MAX_MS at most. */
function whenIntroReady(go: () => void): void {
  if (introIsReady || !introMayPlay()) { go(); return }
  let done = false
  const once = () => {
    if (done) return
    done = true
    clearTimeout(cap)
    onIntroReady = null
    go()
  }
  const cap = setTimeout(once, INTRO_READY_MAX_MS)
  onIntroReady = once
}

/** Android: the system icon is off the screen; the intro starts from there. */
let iconGone: () => void = () => {}
let iconGoneSignal = new Promise<void>((resolve) => { iconGone = resolve })
export const whenLaunchIconGone = (): Promise<void> => iconGoneSignal

let hidden = false
let failsafe: ReturnType<typeof setTimeout> | null = null

/** The launch went straight to a screen: a later loader shows the whole lockup. */
export function skipLaunchName(): void {
  setNameStart(-LAUNCH_NAME_FADE_MS)
}

export function hideNativeSplash(): void {
  if (hidden) return
  hidden = true
  if (failsafe) {
    clearTimeout(failsafe)
    failsafe = null
  }
  if (!Capacitor.isNativePlatform()) return
  if (isAndroidApp()) {
    // Native side: LaunchIcon.java. It waits for the web view's own word that
    // the page is drawn, so no frames are counted here.
    void Promise.race([introDecision, new Promise((r) => setTimeout(r, INTRO_DECISION_MAX_MS))])
      .then(() => LaunchIcon.release())
      .catch(() => { /* never leave the name waiting */ })
      .finally(() => {
        iconGone()
        if (nameStartsAt === null) setNameStart(performance.now() + LAUNCH_NAME_WAIT_MS)
        switchToLightNativeSurface()
      })
    return
  }
  // Two frames: the DOM the caller saw committed must actually be on screen
  // before the native layer above it goes away.
  whenIntroReady(() => requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      void SplashScreen.hide({ fadeOutDuration: 0 })
        .catch(() => {
          /* plugin missing or already hidden — nothing to recover */
        })
        .finally(switchToLightNativeSurface)
    })
  }))
}

/**
 * iOS: once the launch artwork is gone, the violet that sits under the web
 * page (capacitor.config.ts backgroundColor, chosen so the hand-off never
 * flashes white) has done its job — switch it to white, or it shows as a strip
 * below pages that exactly fit the screen (the WKWebView's layout viewport is
 * shorter than the screen with contentInset 'automatic'). Native side:
 * ios/App/App/MainViewController.swift. Older store builds lack the plugin;
 * the call then fails quietly.
 */
const LaunchIcon = registerPlugin<{ release(): Promise<void>; canvas(o: { on: boolean }): Promise<void> }>('LaunchIcon')
const AppSurface = registerPlugin<{ applyLightSurface(): Promise<void>; canvas(o: { on: boolean }): Promise<void> }>('AppSurface')

function switchToLightNativeSurface(): void {
  // The app below the splash is white: dark status-bar icons (Info.plist
  // starts them white for the violet launch artwork). The welcome screen at
  // '/' sets its own; any other entry (signed-in launch, deep link) gets dark
  // ones here. Without this they stayed white on white once the web view ran
  // under the status bar (contentInset 'never').
  if (typeof window !== 'undefined' && window.location.pathname !== '/') {
    void setStatusBarForBackground('light-bg')
  }
  if (Capacitor.getPlatform() !== 'ios') return
  void AppSurface.applyLightSurface().catch(() => {
    /* older build without the plugin */
  })
}

export function armLaunchSplashFailsafe(): void {
  if (hidden || failsafe || !Capacitor.isNativePlatform()) return
  failsafe = setTimeout(() => {
    failsafe = null
    hideNativeSplash()
  }, FAILSAFE_MS)
}

/** Test-only: reset module state between cases. */
export function __resetLaunchSplashForTests(): void {
  hidden = false
  warmed = null
  nameStartsAt = null
  nameListeners.clear()
  introDecision = new Promise<void>((resolve) => { introDecided = resolve })
  introIsReady = false
  onIntroReady = null
  iconGoneSignal = new Promise<void>((resolve) => { iconGone = resolve })
  canvasHolders = 0
  releaseBootCanvas = null
  applyLaunchCanvas(false)
  if (failsafe) clearTimeout(failsafe)
  failsafe = null
}
