import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { BottomSheet } from '@/components/ui/BottomSheet'

// Every close the app triggers slides down (UX lead, 2026-12-13).
const setReduceMotion = (on: boolean) => Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: (q: string) => ({ matches: on && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
})
afterEach(() => { setReduceMotion(false); document.querySelectorAll('[data-sheet-ghost]').forEach((n) => n.remove()) })

describe('BottomSheet animated close', () => {
  it('stays mounted, hidden from assistive tech and taps, until the slide ends', async () => {
    setReduceMotion(false)
    const { rerender } = render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>Body</p></BottomSheet>)
    rerender(<BottomSheet open={false} onClose={() => {}} ariaLabel="Sheet"><p>Body</p></BottomSheet>)
    const frame = document.querySelector('[data-closing]') as HTMLElement
    expect(frame).not.toBeNull()
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    expect(frame.style.pointerEvents).toBe('none')
    // The last children stay on the panel while it slides.
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(frame.textContent).toContain('Body')
    await waitFor(() => expect(document.querySelector('[data-closing]')).toBeNull(), { timeout: 3000 })
  })

  it('blurs a focused field at the start, so the keyboard goes down with the sheet', () => {
    const { rerender } = render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><input aria-label="f" /></BottomSheet>)
    const field = screen.getByLabelText('f')
    field.focus()
    expect(document.activeElement).toBe(field)
    rerender(<BottomSheet open={false} onClose={() => {}} ariaLabel="Sheet"><input aria-label="f" /></BottomSheet>)
    expect(document.activeElement).not.toBe(field)
  })

  it('Reduce Motion: a 200 ms fade', async () => {
    setReduceMotion(true)
    const { rerender } = render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>Body</p></BottomSheet>)
    rerender(<BottomSheet open={false} onClose={() => {}} ariaLabel="Sheet"><p>Body</p></BottomSheet>)
    const panel = (document.querySelector('[data-closing]') as HTMLElement).children[1] as HTMLElement
    expect(panel.style.opacity).toBe('0')
    expect(panel.style.transition).toContain('200ms')
    await waitFor(() => expect(document.querySelector('[data-closing]')).toBeNull())
  })

  it('a sheet its owner unmounts slides out as a static copy that takes no taps', async () => {
    const { unmount } = render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>Body</p></BottomSheet>)
    // jsdom lays nothing out: give the panel a real size, as on a phone.
    const panel = screen.getByRole('dialog')
    panel.getBoundingClientRect = () => ({ top: 500, height: 400, bottom: 900, left: 0, right: 400, width: 400, x: 0, y: 500, toJSON() {} }) as DOMRect
    unmount()
    const ghost = document.querySelector('[data-sheet-ghost]') as HTMLElement
    expect(ghost).not.toBeNull()
    expect(ghost.style.pointerEvents).toBe('none')
    expect(ghost.querySelector('[role="dialog"]')).toBeNull()
    await waitFor(() => expect(document.querySelector('[data-sheet-ghost]')).toBeNull(), { timeout: 3000 })
  })
})

describe('springToward', () => {
  it('reaches the stop point and starts at rest', async () => {
    const { springToward } = await import('@/lib/sheetGhost')
    const { duration, easing } = springToward({ response: 0.42, damping: 1 }, 0, 800, 920)
    expect(duration).toBeGreaterThan(200)
    expect(duration).toBeLessThan(700)
    const pts = easing.slice(7, -1).split(', ').map(Number)
    expect(pts[0]).toBe(0)
    expect(pts[pts.length - 1]).toBe(1)
    for (let i = 1; i < pts.length; i++) expect(pts[i]).toBeGreaterThanOrEqual(pts[i - 1])
  })
})

describe('compositor slide', () => {
  it('closes in place with Web Animations where linear() is supported, then unmounts', async () => {
    setReduceMotion(false)
    const calls: Keyframe[][] = []
    const anims: { onfinish: (() => void) | null }[] = []
    const animate = vi.fn(function (this: HTMLElement, frames: Keyframe[]) {
      calls.push(frames)
      const a = { onfinish: null as (() => void) | null, oncancel: null, startTime: 0, cancel() {} }
      anims.push(a)
      return a as unknown as Animation
    })
    const prevAnimate = HTMLElement.prototype.animate
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate
    const prevCSS = globalThis.CSS
    globalThis.CSS = { supports: () => true } as unknown as typeof CSS
    try {
      const { rerender } = render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>Body</p></BottomSheet>)
      rerender(<BottomSheet open={false} onClose={() => {}} ariaLabel="Sheet"><p>Body</p></BottomSheet>)
      expect(animate).toHaveBeenCalled()
      expect(String(calls[0][1].transform)).toMatch(/translate3d\(0, \d/)
      expect(document.querySelector('[data-closing]')).not.toBeNull()
      anims[0].onfinish?.()
      await waitFor(() => expect(document.querySelector('[data-closing]')).toBeNull())
    } finally {
      HTMLElement.prototype.animate = prevAnimate
      globalThis.CSS = prevCSS
    }
  })
})

// Said on every redraw, it wiped the message a comment had just raised (iPhone review 2026-12-20).
it('tells the rest of the app it opened once, not on every redraw', () => {
  const heard = vi.fn()
  document.addEventListener('hockia:overlay-opened', heard)
  const { rerender } = render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>A</p></BottomSheet>)
  rerender(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>B</p></BottomSheet>)
  document.removeEventListener('hockia:overlay-opened', heard)
  expect(heard).toHaveBeenCalledTimes(1)
})
