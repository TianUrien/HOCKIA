/**
 * Splash intro (founder 2026-10-26): native only, first launch after install
 * or update, never with Reduce Motion.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = { current: true }
const version = { current: { version: '1.4.0', build: '40' } as { version: string; build: string } | null }
const platform = { current: 'ios' }
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.current, getPlatform: () => platform.current }, registerPlugin: () => ({ canvas: () => Promise.resolve(), release: () => Promise.resolve(), applyLightSurface: () => Promise.resolve() }) }))
const splashHide = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: { hide: splashHide } }))
vi.mock('@/lib/appVersion', () => ({ getAppVersion: () => Promise.resolve(version.current) }))

import LaunchIntro from '@/components/LaunchIntro'
import { hideNativeSplash, __resetLaunchSplashForTests } from '@/lib/launchSplash'

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

describe('LaunchIntro', () => {
  beforeEach(() => {
    localStorage.clear()
    native.current = true
    platform.current = 'ios'
    version.current = { version: '1.4.0', build: '40' }
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
  })

  it('renders nothing on the web', () => {
    native.current = false
    render(<LaunchIntro />)
    expect(screen.queryByTestId('launch-intro')).toBeNull()
  })

  it('renders nothing with Reduce Motion', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia
    render(<LaunchIntro />)
    expect(screen.queryByTestId('launch-intro')).toBeNull()
  })

  it('first launch of a version: plays and remembers the version', async () => {
    render(<LaunchIntro />)
    expect(screen.getByTestId('launch-intro')).toBeInTheDocument()
    await flush()
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
    expect(localStorage.getItem('hockia-splash-intro-seen')).toBe('1.4.0+40')
  })

  it('same version again: does not play, fades out', async () => {
    localStorage.setItem('hockia-splash-intro-seen', '1.4.0+40')
    render(<LaunchIntro />)
    await flush()
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
    expect(screen.getByTestId('launch-intro')).toHaveStyle({ opacity: '0' })
  })

  it('Android: covers nothing until it is known to play, and never on later launches', async () => {
    platform.current = 'android'
    const first = render(<LaunchIntro />)
    expect(screen.queryByTestId('launch-intro')).toBeNull()
    await flush()
    expect(screen.getByTestId('launch-intro')).toBeInTheDocument()
    first.unmount()
    render(<LaunchIntro />)
    await flush()
    expect(screen.queryByTestId('launch-intro')).toBeNull()
  })

  it('Android: the mark waits for the system icon to go, then fades out as the clip starts', async () => {
    vi.useFakeTimers()
    try {
      platform.current = 'android'
      __resetLaunchSplashForTests()
      const play = HTMLMediaElement.prototype.play
      const { container } = render(<LaunchIntro />)
      await flush()
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(screen.getByTestId('launch-intro-mark')).toHaveStyle({ opacity: '1' })
      expect(container.querySelector('video')).toHaveAttribute('poster', expect.stringMatching(/^data:image\/gif/))
      expect(play).not.toHaveBeenCalled()
      hideNativeSplash()
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(screen.getByTestId('launch-intro-mark')).toHaveStyle({ opacity: '0' })
      expect(play).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })

  it('after an update: plays again', async () => {
    localStorage.setItem('hockia-splash-intro-seen', '1.3.22+35')
    render(<LaunchIntro />)
    await flush()
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
  })

  it('an unplayable <source> (HEVC on Android) does not end the intro; a real media error does', async () => {
    const { container } = render(<LaunchIntro />)
    await flush()
    const video = container.querySelector('video') as HTMLVideoElement
    fireEvent.error(video)
    expect(screen.getByTestId('launch-intro')).toHaveStyle({ opacity: '1' })
    Object.defineProperty(video, 'error', { value: { code: 4 }, configurable: true })
    fireEvent.error(video)
    expect(screen.getByTestId('launch-intro')).toHaveStyle({ opacity: '0' })
  })

  it('iOS: starts at the first drawn frame, so the poster never gives way to a blank', async () => {
    const { container } = render(<LaunchIntro />)
    await flush()
    expect((container.querySelector('video') as HTMLVideoElement).currentTime).toBeCloseTo(0.27, 2)
  })

  it('Android: starts where the empty lead equals the 200 ms mark fade', async () => {
    platform.current = 'android'
    __resetLaunchSplashForTests()
    const { container } = render(<LaunchIntro />)
    await flush()
    hideNativeSplash()
    await flush()
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect((container.querySelector('video') as HTMLVideoElement).currentTime).toBeCloseTo(0.07, 2)
  })

  it('leaves when the motion ends, not at the clip\'s last frame, and without a pause after it', async () => {
    vi.useFakeTimers()
    try {
      render(<LaunchIntro />)
      await flush()
      // Played from 0.27 s; the motion ends at 2.35 s of the clip.
      await act(async () => { await vi.advanceTimersByTimeAsync(2070) })
      expect(screen.getByTestId('launch-intro')).toHaveStyle({ opacity: '1' })
      await act(async () => { await vi.advanceTimersByTimeAsync(20) })
      expect(screen.getByTestId('launch-intro')).toHaveStyle({ opacity: '0' })
    } finally { vi.useRealTimers() }
  })

  it('the clip ending leaves at once', async () => {
    const { container } = render(<LaunchIntro />)
    await flush()
    fireEvent.ended(container.querySelector('video') as HTMLVideoElement)
    expect(screen.getByTestId('launch-intro')).toHaveStyle({ opacity: '0' })
  })

  it('iOS: tells the launch artwork it can go once the clip plays, or at once when it will not', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] })
    try {
      const hidden = splashHide.mockReset().mockResolvedValue(undefined)
      __resetLaunchSplashForTests()
      const { container } = render(<LaunchIntro />)
      await flush()
      hideNativeSplash()
      await act(async () => { await vi.advanceTimersByTimeAsync(100) })
      expect(hidden).not.toHaveBeenCalled()
      fireEvent.playing(container.querySelector('video') as HTMLVideoElement)
      await act(async () => { await vi.advanceTimersByTimeAsync(50) })
      expect(hidden).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })

  it('Reduce Motion still skips the clip and does not hold the launch artwork', async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] })
    try {
      const hidden = splashHide.mockReset().mockResolvedValue(undefined)
      __resetLaunchSplashForTests()
      render(<LaunchIntro />)
      await flush()
      expect(screen.queryByTestId('launch-intro')).toBeNull()
      expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
      hideNativeSplash()
      await act(async () => { await vi.advanceTimersByTimeAsync(50) })
      expect(hidden).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })
})
