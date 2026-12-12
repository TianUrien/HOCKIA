/**
 * Nav v2 decision 10: bars slide away on scroll down and return on scroll up
 * (Home, Community, Opportunities); never under Reduce Motion; off when disabled.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useHideOnScroll } from '@/hooks/useHideOnScroll'

const scrollTo = (y: number) => {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
  act(() => { window.dispatchEvent(new Event('scroll')) })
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
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    const reduced = renderHook(() => useHideOnScroll(true))
    scrollTo(100); scrollTo(300)
    expect(reduced.result.current.hidden).toBe(false)
  })
})
