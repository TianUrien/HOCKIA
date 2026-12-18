/**
 * Nav v2 follow-up (UX 2026-12-12): the drawer closes on a right-to-left swipe
 * past a third of its width or on a fast flick; the status-bar strip fades in
 * from the first point of scroll.
 */
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { drawerSwipeCloses } from '@/lib/navDrawer'
import { StatusBarStrip } from '@/components/nav/StatusBarStrip'

describe('drawerSwipeCloses', () => {
  it('closes past a third of the width', () => {
    expect(drawerSwipeCloses(-110, 900, 320)).toBe(true)
    expect(drawerSwipeCloses(-100, 900, 320)).toBe(false)
  })
  it('closes on a fast flick, not on a slow short drag', () => {
    expect(drawerSwipeCloses(-60, 80, 320)).toBe(true)
    expect(drawerSwipeCloses(-60, 600, 320)).toBe(false)
  })
  it('never closes on a rightward drag or a tiny twitch', () => {
    expect(drawerSwipeCloses(80, 50, 320)).toBe(false)
    expect(drawerSwipeCloses(-10, 5, 320)).toBe(false)
  })
})

describe('StatusBarStrip', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0 })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
  })
  afterEach(() => vi.unstubAllGlobals())

  const scrollTo = (y: number) => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
    act(() => { window.dispatchEvent(new Event('scroll')) })
  }

  it('is clear at the top and fades in from the first point of scroll', () => {
    render(<StatusBarStrip />)
    const strip = screen.getByTestId('status-bar-strip')
    expect(strip.style.opacity).toBe('0')
    scrollTo(6)
    expect(strip.style.opacity).toBe('0.25')
    scrollTo(200)
    expect(strip.style.opacity).toBe('1')
  })

  it('renders nothing when disabled', () => {
    render(<StatusBarStrip enabled={false} />)
    expect(screen.queryByTestId('status-bar-strip')).toBeNull()
  })
})

describe('StatusBarStrip solid (sign-in, sign-up)', () => {
  it('is drawn at once, page-coloured, before any scroll', () => {
    render(<StatusBarStrip solid />)
    const strip = screen.getByTestId('status-bar-strip')
    expect(strip.getAttribute('style') ?? '').not.toContain('opacity')
    expect(strip.className).toContain('bg-white')
    expect(strip.className).not.toContain('bg-white/80')
  })
})
