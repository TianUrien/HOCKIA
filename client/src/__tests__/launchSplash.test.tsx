import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Native launch-splash hand-off (01-E artwork, 2026-08-21).
 *
 * Contract: the native splash (launchAutoHide:false) is released ONLY when the
 * web app has a real first frame — never on a timer. Two reporters:
 *   NativeLaunchSplash  → when its identical artwork has decoded
 *   LaunchSplashController → immediately, when the first commit has no splash
 * Plus a failsafe that fires only if neither reported (broken image), so a
 * user can never be trapped behind the native layer.
 */
const m = vi.hoisted(() => ({
  native: true,
  platform: 'ios' as 'ios' | 'android' | 'web',
  hide: vi.fn(() => Promise.resolve()),
  lightSurface: vi.fn(() => Promise.resolve()),
  release: vi.fn(() => Promise.resolve()),
  canvas: vi.fn(() => Promise.resolve()),
  iosSides: vi.fn(() => Promise.resolve()),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => m.native, getPlatform: () => m.platform },
  registerPlugin: (name: string) => (name === 'LaunchIcon' ? { release: m.release, canvas: m.canvas } : { applyLightSurface: m.lightSurface, canvas: m.iosSides }),
}))
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: { hide: m.hide } }))

import { hideNativeSplash, armLaunchSplashFailsafe, holdLaunchCanvas, reportIntroDecided, reportIntroReady, rememberIntroBuild, INTRO_BUILD_KEY, warmLaunchArtwork, LAUNCH_ARTWORK_URL, LAUNCH_CANVAS_COLOR, paintBootLaunchCanvas, __resetLaunchSplashForTests } from '@/lib/launchSplash'
import NativeLaunchSplash from '@/components/NativeLaunchSplash'
import LaunchSplashController from '@/components/LaunchSplashController'

const flushFrames = () => act(() => { vi.advanceTimersByTime(50) })

describe('launch splash hand-off', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] })
    m.native = true
    m.platform = 'ios'
    m.hide.mockClear()
    m.lightSurface.mockClear()
    m.release.mockReset().mockResolvedValue(undefined)
    __resetLaunchSplashForTests()
    reportIntroReady() // no intro on these launches; see 'iOS: waits for the intro' below
  })
  afterEach(() => { vi.useRealTimers() })

  it('iOS: the launch artwork waits for the intro\'s first frame', () => {
    __resetLaunchSplashForTests()
    hideNativeSplash(); flushFrames()
    act(() => { vi.advanceTimersByTime(1000) })
    expect(m.hide).not.toHaveBeenCalled()
    reportIntroReady(); flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
  })

  it('iOS: a later launch of a build that already decided does not wait for the intro', () => {
    vi.stubEnv('VITE_SENTRY_RELEASE', 'build-a')
    try {
      __resetLaunchSplashForTests()
      rememberIntroBuild()
      expect(localStorage.getItem(INTRO_BUILD_KEY)).toBe('build-a')
      hideNativeSplash(); flushFrames()
      expect(m.hide).toHaveBeenCalledTimes(1)
    } finally { vi.unstubAllEnvs(); localStorage.removeItem(INTRO_BUILD_KEY) }
  })

  it('iOS: a new build (an update) waits for the intro again', () => {
    localStorage.setItem(INTRO_BUILD_KEY, 'build-a')
    vi.stubEnv('VITE_SENTRY_RELEASE', 'build-b')
    try {
      __resetLaunchSplashForTests()
      hideNativeSplash(); flushFrames()
      expect(m.hide).not.toHaveBeenCalled()
      reportIntroReady(); flushFrames()
      expect(m.hide).toHaveBeenCalledTimes(1)
    } finally { vi.unstubAllEnvs(); localStorage.removeItem(INTRO_BUILD_KEY) }
  })

  it('iOS: with Reduce Motion the artwork never waits', () => {
    const before = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia
    try {
      __resetLaunchSplashForTests()
      hideNativeSplash(); flushFrames()
      expect(m.hide).toHaveBeenCalledTimes(1)
    } finally { window.matchMedia = before }
  })

  it('iOS: an intro that never shows a frame holds the artwork 1.5 s at most', () => {
    __resetLaunchSplashForTests()
    hideNativeSplash()
    act(() => { vi.advanceTimersByTime(1450) })
    expect(m.hide).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(50) }); flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
    reportIntroReady(); flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
  })

  it('hides the native splash exactly once, after two frames, with no fade', () => {
    hideNativeSplash()
    expect(m.hide).not.toHaveBeenCalled() // waits for the committed DOM to paint
    flushFrames()
    hideNativeSplash(); hideNativeSplash()
    flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
    expect(m.hide).toHaveBeenCalledWith({ fadeOutDuration: 0 })
  })

  it('iOS: once the splash is gone, the violet under the page turns white', async () => {
    hideNativeSplash(); flushFrames()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(m.lightSurface).toHaveBeenCalledTimes(1)
  })

  it('Android keeps its surface (no plugin call)', async () => {
    m.platform = 'android'
    hideNativeSplash(); flushFrames()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(m.lightSurface).not.toHaveBeenCalled()
  })

  describe('Android: one mark, then the name joins it', () => {
    const name = () => screen.getByTestId('launch-name')
    const markLoads = () => fireEvent.load(screen.getByTestId('native-launch-splash').querySelector('img')!)
    const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve() })
    let now = 0
    beforeEach(() => {
      m.platform = 'android'
      reportIntroDecided()
      now = 1000
      vi.spyOn(performance, 'now').mockImplementation(() => now)
    })
    afterEach(() => { vi.restoreAllMocks() })

    it('shows the mark alone until the system icon is gone, then waits 500 ms to fade the name in', async () => {
      let gone!: () => void
      m.release.mockImplementation(() => new Promise<undefined>((r) => { gone = () => r(undefined) }))
      render(<div><NativeLaunchSplash /><LaunchSplashController /></div>)
      expect(screen.getByTestId('native-launch-splash').querySelector('img')!.getAttribute('src')).toBe('/native/launch-mark.webp')
      markLoads(); await settle()
      expect(m.release).toHaveBeenCalledTimes(1)
      expect(m.hide).not.toHaveBeenCalled()
      expect(name().style.opacity).toBe('0')
      gone(); await settle()
      expect(name().style.animation).toContain('200ms ease-out 500ms both')
    })

    it('a second loader picks the fade up, and a later one shows the whole lockup', async () => {
      const first = render(<NativeLaunchSplash />)
      markLoads(); await settle(); first.unmount()
      now += 100
      const second = render(<NativeLaunchSplash />)
      expect(name().style.animation).toContain('200ms ease-out 400ms both')
      second.unmount()
      now += 60_000
      render(<NativeLaunchSplash />)
      expect(name().style.animation).toContain('200ms ease-out -59600ms both')
    })

    it('a launch straight to a screen: a loader after it shows the whole lockup', async () => {
      render(<LaunchSplashController />); await settle()
      render(<NativeLaunchSplash />)
      expect(name().style.animation).toContain('200ms ease-out -1200ms both')
    })

    it('the icon stays until the intro is settled, and never longer than 500 ms', async () => {
      __resetLaunchSplashForTests()
      render(<LaunchSplashController />); await settle()
      expect(m.release).not.toHaveBeenCalled()
      act(() => { vi.advanceTimersByTime(500) }); await settle()
      expect(m.release).toHaveBeenCalledTimes(1)
    })

    it('the sides of a tablet keep the launch colour until the last launch screen goes', () => {
      const release = holdLaunchCanvas()
      expect(m.canvas).toHaveBeenLastCalledWith({ on: true })
      release()
      expect(m.canvas).toHaveBeenLastCalledWith({ on: false })
    })

    it('a failed release still brings the name in', async () => {
      m.release.mockRejectedValue(new Error('no plugin'))
      render(<NativeLaunchSplash />)
      markLoads(); await settle()
      expect(name().style.animation).toContain('500ms both')
    })
  })

  it('is a no-op on the web', () => {
    m.native = false
    hideNativeSplash(); flushFrames()
    expect(m.hide).not.toHaveBeenCalled()
  })

  it('NativeLaunchSplash: the artwork decoding is what releases the native splash', () => {
    render(<NativeLaunchSplash />)
    const img = screen.getByTestId('native-launch-splash').querySelector('img')!
    expect(img.getAttribute('src')).toBe('/native/launch-editorial.webp')
    flushFrames()
    expect(m.hide).not.toHaveBeenCalled() // not before the image is ready
    fireEvent.load(img); flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
  })

  it('NativeLaunchSplash: waits for the bitmap to DECODE, not just load (no flat-colour frame)', async () => {
    let resolveDecode!: () => void
    const decode = vi.fn(() => new Promise<void>(r => { resolveDecode = r }))
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { value: decode, configurable: true })
    try {
      render(<NativeLaunchSplash />)
      const img = screen.getByTestId('native-launch-splash').querySelector('img')!
      expect(img.getAttribute('decoding')).toBe('sync')
      fireEvent.load(img); flushFrames()
      expect(decode).toHaveBeenCalledTimes(1)
      expect(m.hide).not.toHaveBeenCalled() // bytes loaded, bitmap not ready → still native
      await act(async () => { resolveDecode(); await Promise.resolve() })
      flushFrames()
      expect(m.hide).toHaveBeenCalledTimes(1)
    } finally {
      delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).decode
    }
  })

  it('NativeLaunchSplash: a broken image still releases (never trap the user)', () => {
    render(<NativeLaunchSplash />)
    fireEvent.error(screen.getByTestId('native-launch-splash').querySelector('img')!)
    flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
  })

  it('controller: first frame WITHOUT a splash → release immediately', () => {
    render(<div><LaunchSplashController /></div>)
    flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
  })

  it('controller: first frame WITH the splash → defer to the splash, do not release', () => {
    render(<div><NativeLaunchSplash /><LaunchSplashController /></div>)
    flushFrames()
    expect(m.hide).not.toHaveBeenCalled()
  })

  it('warm-up: native pre-fetches AND decodes the artwork once; web does nothing', () => {
    const decode = vi.fn(() => Promise.resolve())
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { value: decode, configurable: true })
    const srcs: string[] = []
    const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!
    Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get: desc.get, set(v: string) { srcs.push(v); desc.set!.call(this, v) } })
    try {
      warmLaunchArtwork(); warmLaunchArtwork()
      expect(srcs).toEqual([LAUNCH_ARTWORK_URL])
      expect(decode).toHaveBeenCalledTimes(1)
      __resetLaunchSplashForTests(); m.native = false
      warmLaunchArtwork()
      expect(srcs).toHaveLength(1)
    } finally {
      Object.defineProperty(HTMLImageElement.prototype, 'src', desc)
      delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).decode
    }
  })

  it('failsafe fires only when nothing reported, at 4s — never on a healthy launch', () => {
    armLaunchSplashFailsafe()
    act(() => { vi.advanceTimersByTime(3999) })
    expect(m.hide).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) }); flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
  })

  it('failsafe is cancelled by a normal release (no double hide)', () => {
    armLaunchSplashFailsafe()
    hideNativeSplash(); flushFrames()
    act(() => { vi.advanceTimersByTime(5000) }); flushFrames()
    expect(m.hide).toHaveBeenCalledTimes(1)
  })
  describe('launch canvas (no white home-indicator band)', () => {
    const canvas = () => [document.documentElement.style.backgroundColor, document.body.style.backgroundColor]
    const CANVAS = 'rgb(251, 250, 253)' // #fbfafd, the launch canvas

    it('is the launch canvas colour', () => {
      expect(LAUNCH_CANVAS_COLOR).toBe('#fbfafd')
    })

    it('boot paint → splash first frame: html+body hold the canvas while the splash is up, white canvas returns on unmount', () => {
      paintBootLaunchCanvas()
      expect(canvas()).toEqual([CANVAS, CANVAS])
      const { unmount } = render(<div><NativeLaunchSplash /><LaunchSplashController /></div>)
      expect(canvas()).toEqual([CANVAS, CANVAS]) // controller dropped the boot hold, the splash still holds
      unmount()
      expect(canvas()).toEqual(['', ''])
    })

    it('boot paint → destination first frame: released on the first commit', () => {
      paintBootLaunchCanvas()
      render(<div><LaunchSplashController /></div>)
      expect(canvas()).toEqual(['', ''])
    })

    it('a splash mounted later in the session holds the canvas only while mounted', () => {
      const { unmount } = render(<NativeLaunchSplash />)
      expect(canvas()).toEqual([CANVAS, CANVAS])
      unmount()
      expect(canvas()).toEqual(['', ''])
    })

    // Fault 70: on an iPad the sides around the 640 pt page follow the canvas,
    // through the app's own native plugin, never through Android's.
    it('iOS tells the native side when the canvas is held and when it is let go', () => {
      m.iosSides.mockClear(); m.canvas.mockClear()
      const { unmount } = render(<NativeLaunchSplash />)
      expect(m.iosSides).toHaveBeenLastCalledWith({ on: true })
      unmount()
      expect(m.iosSides).toHaveBeenLastCalledWith({ on: false })
      expect(m.canvas).not.toHaveBeenCalled()
    })

    it('Android keeps its own canvas call and never uses the iOS one', () => {
      m.platform = 'android'
      m.iosSides.mockClear()
      const { unmount } = render(<NativeLaunchSplash />)
      unmount()
      expect(m.iosSides).not.toHaveBeenCalled()
    })

    it('web: never touches the page canvas', () => {
      m.native = false
      paintBootLaunchCanvas()
      render(<NativeLaunchSplash />)
      expect(canvas()).toEqual(['', ''])
    })
  })
})
