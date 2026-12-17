import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore, type CSSProperties, type SyntheticEvent } from 'react'
import { tCommon } from '@/i18n/ns/common'
import { getLaunchNameStart, hideNativeSplash, holdLaunchCanvas, isAndroidApp, LAUNCH_ARTWORK_URL, LAUNCH_CANVAS_COLOR, LAUNCH_MARK_URL, LAUNCH_NAME_FADE_MS, onLaunchNameStart } from '@/lib/launchSplash'

/**
 * NativeLaunchSplash — in-app continuation of the NATIVE LAUNCH SCREEN.
 *
 * Artwork: Figma "01-E · First run — Violet editorial" (node 83:1680), the
 * SAME image the OS shows as the launch screen (ios Splash.imageset, android
 * drawable/splash). Rendered full-bleed with cover scaling and centre anchor —
 * the lockup stays centred and whole on every aspect ratio; only the gradient
 * bleed and the decorative stick crop at the edges. Nothing is recreated or
 * overlaid: the artwork already contains the complete design.
 *
 * Rendered whenever the native app must wait before it knows which screen is
 * the truth (auth hydration, redirect-in-flight, lazy chunk). Because it is
 * pixel-matched to the native splash, the user just perceives the launch
 * screen lasting a moment longer — never a spinner, never a wrong screen.
 *
 * When the image has decoded it tells the native layer it can go
 * (lib/launchSplash) — that is the ONLY thing that ends the native splash on
 * a launch that lands here, so the hand-off is continuous and never timed.
 *
 * Android always centres its launch icon, so there this is the same mark in
 * the same place, and the name and the line join it (see AndroidLockup).
 */
export default function NativeLaunchSplash() {
  // While the artwork is up, the page canvas (html/body) is the artwork's
  // bottom colour, so the iOS home-indicator band outside this fixed layer is
  // never white (lib/launchSplash → holdLaunchCanvas). Layout effect: applied
  // before the browser paints this frame.
  useLayoutEffect(() => holdLaunchCanvas(), [])
  // `load` fires when the bytes are in, not when the bitmap is ready to
  // paint — releasing the native layer on `load` alone showed one flat-violet
  // frame on slower devices (iPhone SE, simulator burst 2026-08-21). Wait for
  // decode(); a broken image releases too, so nobody is ever trapped.
  const onLoad = useCallback((e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    const release = () => hideNativeSplash()
    if (typeof img.decode === 'function') void img.decode().then(release, release)
    else release()
  }, [])
  const onError = useCallback(() => hideNativeSplash(), [])
  return (
    <div
      data-testid="native-launch-splash"
      className="fixed inset-0 z-[9995] overflow-hidden"
      style={{ backgroundColor: LAUNCH_CANVAS_COLOR }}
      aria-label={tCommon('skeletons.launch')}
    >
      {isAndroidApp() ? <AndroidLockup onLoad={onLoad} onError={onError} /> : <img
        src={LAUNCH_ARTWORK_URL}
        alt=""
        width={1170}
        height={2532}
        decoding="sync"
        fetchPriority="high"
        draggable={false}
        onLoad={onLoad}
        onError={onError}
        className={FULL_BLEED}
      />}
    </div>
  )
}

const FULL_BLEED = 'absolute inset-0 h-full w-full max-w-none select-none object-cover object-center'

/**
 * The system draws res/drawable/splash_icon at 288 dp in the middle of the
 * screen; the same drawing goes here at 288 px. In that drawing the mark is
 * 115.5 px wide and starts 43.25 px above the middle, which sets the scale and
 * the place of the vertical lockup the name comes from (687.3 × 480.9 units,
 * mark 416.8 wide). --launch-shift: LaunchIcon.java, 0 unless the system bars
 * take room away from the page. The line keeps the artwork's own size and place.
 */
const MARK = { left: 'calc(50% - 144px)', top: 'calc(50% + var(--launch-shift, 0px) - 144px)', width: 288, height: 288 }
const NAME = { left: 'calc(50% - 95.25px)', top: 'calc(50% + var(--launch-shift, 0px) - 43.25px)', width: 190.5, height: 133.3 }

function AndroidLockup({ onLoad, onError }: { onLoad: (e: SyntheticEvent<HTMLImageElement>) => void; onError: () => void }) {
  const startsAt = useSyncExternalStore(onLaunchNameStart, getLaunchNameStart)
  // A delay counted from the hand-over: a second loader picks the fade up
  // where the first left it, and one later in the session shows it finished.
  const joining = useMemo<CSSProperties>(() => (startsAt === null
    ? { opacity: 0 }
    : { animation: `launch-name-in ${LAUNCH_NAME_FADE_MS}ms ease-out ${Math.round(startsAt - performance.now())}ms both` }), [startsAt])
  const still = { alt: '', decoding: 'sync', draggable: false } as const
  return (
    <>
      <img {...still} src={LAUNCH_MARK_URL} fetchPriority="high" onLoad={onLoad} onError={onError} className="absolute max-w-none select-none" style={MARK} />
      <div data-testid="launch-name" className="absolute inset-0 motion-reduce:![animation-duration:1ms]" style={joining}>
        <img {...still} src="/native/launch-name.svg" className="absolute max-w-none select-none" style={NAME} />
        <img {...still} src="/native/launch-line.webp" className={FULL_BLEED} />
      </div>
    </>
  )
}
