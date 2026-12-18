import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { getAppVersion } from '@/lib/appVersion'
import { holdLaunchCanvas, isAndroidApp, LAUNCH_CANVAS_COLOR, LAUNCH_MARK_BOX, LAUNCH_MARK_URL, rememberIntroBuild, reportIntroDecided, reportIntroReady, whenLaunchIconGone } from '@/lib/launchSplash'

/**
 * Splash intro (rebrand phase 2, assets/app/splash-intro): the mono logo
 * intro, 3 s, played once after the static launch screen.
 *
 * When (founder 2026-10-26): on the first launch after install and after each
 * app update — never on later launches, never on resume, never with Reduce
 * Motion. Native apps only (the web keeps its own landing).
 *
 * Hand-off: the overlay opens looking exactly like the static splash (the
 * splash artwork without its lockup + the clip's last frame as the poster, at
 * the lockup's size and place), so the native splash can go without a seam.
 * It then plays the clip once and fades out, or fades out straight away when
 * the intro was already seen for this version. Any failure just fades out.
 *
 * Geometry: the splash artwork (1170 × 2532) is drawn with cover scaling, so
 * one artwork pixel = --s = max(100vw / 1170, 100dvh / 2532). Its lockup is
 * 373 px wide, centred, centre 179.5 px above the artwork's middle; in the
 * 1080² clip the lockup is 756 px wide with its centre at (540, 475).
 *
 * Android: the launch mark sits in the middle of the screen, larger
 * (NativeLaunchSplash), so the clip is drawn to land on it, and nothing covers
 * that screen until we know the intro will play; the system icon waits for it.
 * The same mark is under that icon: once the icon is gone it fades out while the
 * bottom line fades in (UX lead, 2026-12-17). The clip starts with the fade: its
 * first 200 ms are empty, so the two never overlap and nobody waits for it.
 */
const SEEN_KEY = 'hockia-splash-intro-seen'
const LOCKUP_W = 373
const CLIP = { size: 1080, lockupW: 756, cx: 540, cy: 475 }
const k = LOCKUP_W / CLIP.lockupW // clip px → artwork px
/** Android lockup: 190.5 px wide, centre 23.4 px below the middle. */
const A = { k: 190.5 / CLIP.lockupW, cy: 23.4 }
const ANDROID_CLIP = {
  width: CLIP.size * A.k,
  height: CLIP.size * A.k,
  left: `calc(50vw - ${(CLIP.cx * A.k).toFixed(2)}px)`,
  top: `calc(50dvh + var(--launch-shift, 0px) + ${(A.cy - CLIP.cy * A.k).toFixed(2)}px)`,
}
const FAILSAFE_MS = 6000
/**
 * Clip timing, measured from splash-intro.webm (2026-12-18). Its first drawn
 * frame is at 0.27 s; the lockup is formed at 1.37 s and settles until 2.33 s;
 * the frames after that are still. iOS opens on the full-logo poster with no
 * fade, so it starts at the first drawn frame (no blank between the poster and
 * the streak). Android fades the mark for OPENING_MS, so it starts where the
 * empty lead equals that fade. The intro leaves when the motion ends, not at
 * the clip's last frame, so the first screen follows the settle at once.
 */
const CLIP_FIRST_INK_S = 0.27
const CLIP_MOTION_ENDS_S = 2.35
/** Android: the mark gives way to the clip. */
const OPENING_MS = 200
/** Longer than LaunchIcon.java's own limits: only for a signal that never comes. */
const ICON_GONE_MAX_MS = 5000

/** Without a poster, Android's web view draws its own grey play button (seen 2026-12-17). */
const NO_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

type Phase = 'deciding' | 'playing' | 'leaving' | 'done'

function reducedMotion(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

export default function LaunchIntro() {
  const [phase, setPhase] = useState<Phase>(() => (Capacitor.isNativePlatform() && !reducedMotion() ? 'deciding' : 'done'))
  const videoRef = useRef<HTMLVideoElement>(null)
  const android = isAndroidApp()
  /** Android waits under the system icon for it to go; iOS starts at once. */
  const [started, setStarted] = useState(!android)

  // Android keeps its launch icon up until this is settled, so the first screen
  // never shows before the intro.
  useEffect(() => {
    if (phase !== 'deciding') reportIntroDecided()
    // iOS: the launch artwork waits for the clip's first frame (onPlaying).
    if (phase === 'leaving' || phase === 'done') reportIntroReady()
  }, [phase])

  const shown = phase === 'playing' || phase === 'leaving'
  useEffect(() => (shown ? holdLaunchCanvas() : undefined), [shown])

  // Decide: play only if this version hasn't shown the intro yet.
  useEffect(() => {
    if (phase !== 'deciding') return
    let cancelled = false
    void getAppVersion().then((info) => {
      if (cancelled) return
      const version = info ? `${info.version}+${info.build}` : 'unknown'
      rememberIntroBuild()
      let seen: string | null = null
      try { seen = localStorage.getItem(SEEN_KEY) } catch { /* private mode */ }
      if (seen === version) { setPhase(android ? 'done' : 'leaving'); return }
      try { localStorage.setItem(SEEN_KEY, version) } catch { /* private mode */ }
      setPhase('playing')
    })
    return () => { cancelled = true }
  }, [phase, android])

  useEffect(() => {
    if (phase !== 'playing' || started) return
    let cancelled = false
    const start = () => { if (!cancelled) setStarted(true) }
    void whenLaunchIconGone().then(start)
    const timer = window.setTimeout(start, ICON_GONE_MAX_MS)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [phase, started])

  // Play once; any failure (codec, autoplay) leaves quietly.
  useEffect(() => {
    if (phase !== 'playing' || !started) return
    const v = videoRef.current
    if (!v) { setPhase('leaving'); return }
    v.currentTime = android ? Math.max(0, CLIP_FIRST_INK_S - OPENING_MS / 1000) : CLIP_FIRST_INK_S
    let leaveTimer: number | undefined
    let cancelled = false
    v.play().then(() => {
      if (cancelled) return
      const left = Math.max(0, CLIP_MOTION_ENDS_S - v.currentTime)
      leaveTimer = window.setTimeout(() => setPhase('leaving'), left * 1000)
    }, () => { if (!cancelled) setPhase('leaving') })
    const failsafe = window.setTimeout(() => setPhase('leaving'), FAILSAFE_MS)
    return () => { cancelled = true; window.clearTimeout(failsafe); window.clearTimeout(leaveTimer) }
  }, [phase, started, android])

  useEffect(() => {
    if (phase !== 'leaving') return
    const t = window.setTimeout(() => setPhase('done'), 260)
    return () => window.clearTimeout(t)
  }, [phase])

  if (phase === 'done' || (android && phase === 'deciding')) return null

  const clipSize = `calc(var(--s) * ${(CLIP.size * k).toFixed(2)})`
  return (
    <div
      data-testid="launch-intro"
      aria-hidden="true"
      className="fixed inset-0 z-[9996] overflow-hidden bg-surface-subtle transition-opacity duration-[250ms] ease-out"
      style={{ ['--s' as string]: 'max(calc(100vw / 1170), calc(100dvh / 2532))', opacity: phase === 'leaving' ? 0 : 1, ...(android && { backgroundColor: LAUNCH_CANVAS_COLOR }) }}
    >
      <img
        src="/native/launch-intro-bg.webp"
        alt=""
        className="absolute inset-0 h-full w-full max-w-none object-cover object-center transition-opacity ease-out"
        style={{ opacity: started ? 1 : 0, transitionDuration: `${OPENING_MS}ms` }}
        draggable={false}
      />
      {android && (
        <img
          data-testid="launch-intro-mark"
          src={LAUNCH_MARK_URL}
          alt=""
          decoding="sync"
          className="absolute max-w-none transition-opacity ease-out"
          style={{ ...LAUNCH_MARK_BOX, opacity: started ? 0 : 1, transitionDuration: `${OPENING_MS}ms` }}
          draggable={false}
        />
      )}
      <video
        ref={videoRef}
        muted
        playsInline
        preload="auto"
        poster={android ? NO_POSTER : '/native/splash-intro-last.png'}
        onPlaying={() => reportIntroReady()}
        onEnded={() => setPhase('leaving')}
        // React also fires this for a <source> the platform can't play (the
        // HEVC .mov on Android) even when the next source plays fine; only a
        // real MediaError on the element means the clip can't play.
        onError={() => { if (videoRef.current?.error) setPhase('leaving') }}
        className="absolute max-w-none"
        style={android ? ANDROID_CLIP : {
          width: clipSize,
          height: clipSize,
          left: `calc(50vw - var(--s) * ${(CLIP.cx * k).toFixed(2)})`,
          top: `calc(50dvh - var(--s) * ${(179.5 + CLIP.cy * k).toFixed(2)})`,
        }}
      >
        {/* iOS: HEVC with alpha; Android WebView: VP9 with alpha. */}
        <source src="/native/splash-intro.mov" type='video/quicktime; codecs="hvc1"' />
        <source src="/native/splash-intro.webm" type="video/webm" />
      </video>
    </div>
  )
}
