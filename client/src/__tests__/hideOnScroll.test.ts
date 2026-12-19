/**
 * Nav v2 decision 10: bars slide away on scroll down and return on scroll up
 * (Home, Community, Opportunities); never under Reduce Motion; off when disabled.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { showBarsOnArrival, useHideOnScroll } from '@/hooks/useHideOnScroll'

/** The page moves on its own: Back restoring the place. */
const restoreTo = (y: number) => {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
  act(() => { window.dispatchEvent(new Event('scroll')) })
}

/** The member scrolls. */
const scrollTo = (y: number) => {
  window.dispatchEvent(new Event('touchmove'))
  restoreTo(y)
}

describe('useHideOnScroll', () => {
  beforeEach(() => {
    // Runs the frame at once; returns 0 so the hook's "frame pending" guard never sticks.
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0 })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('hides after scrolling down past the top, shows again on scroll up', () => {
    const { result } = renderHook(() => useHideOnScroll(true))
    scrollTo(100)
    scrollTo(200)
    expect(result.current.hidden).toBe(true)
    scrollTo(190)
    expect(result.current.hidden).toBe(false)
  })

  it('stays shown within 48 pt of the top', () => {
    const { result } = renderHook(() => useHideOnScroll(true))
    scrollTo(40)
    expect(result.current.hidden).toBe(false)
  })

  it('never hides when disabled or under Reduce Motion', () => {
    const off = renderHook(() => useHideOnScroll(false))
    scrollTo(100); scrollTo(300)
    expect(off.result.current.hidden).toBe(false)
    off.unmount()
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    const reduced = renderHook(() => useHideOnScroll(true))
    scrollTo(100); scrollTo(300)
    expect(reduced.result.current.hidden).toBe(false)
  })

  it('a place restored by Back does not hide the bars; the member\'s scroll does', () => {
    const { result } = renderHook(() => useHideOnScroll(true))
    restoreTo(600); restoreTo(1500)
    expect(result.current.hidden).toBe(false)
    scrollTo(1520)
    expect(result.current.hidden).toBe(true)
  })

  it('arriving at another screen shows them again', () => {
    const { result } = renderHook(() => useHideOnScroll(true))
    scrollTo(100); scrollTo(400)
    expect(result.current.hidden).toBe(true)
    act(() => showBarsOnArrival())
    restoreTo(0); restoreTo(900)
    expect(result.current.hidden).toBe(false)
  })

  it('one that mounts later agrees with the others at once', () => {
    const first = renderHook(() => useHideOnScroll(true))
    scrollTo(100); scrollTo(400)
    const later = renderHook(() => useHideOnScroll(true))
    expect(later.result.current.hidden).toBe(true)
    scrollTo(380)
    expect([first.result.current.hidden, later.result.current.hidden]).toEqual([false, false])
  })
})
