import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { SHEET_CLOSE_VELOCITY, SHEET_VELOCITY_WINDOW_MS, sheetDragCloses, sheetDragVelocity, startsSheetDrag } from '@/lib/sheetDrag'

describe('sheetDragCloses (motion spec: close below 75 % or > 600 pt/s)', () => {
  it('closes past a quarter of the height', () => {
    expect(sheetDragCloses(101, 400, 0)).toBe(true)
    expect(sheetDragCloses(99, 400, 0)).toBe(false)
  })
  it('closes on a fast flick however short', () => {
    expect(sheetDragCloses(30, 400, 900)).toBe(true)
    expect(sheetDragCloses(30, 400, 400)).toBe(false)
  })
  it('never closes on an upward release', () => {
    expect(sheetDragCloses(0, 400, 2000)).toBe(false)
  })
})

describe('startsSheetDrag', () => {
  it('starts on a downward, mostly vertical move with nothing scrolled', () => {
    expect(startsSheetDrag(2, 12, null)).toBe(true)
    expect(startsSheetDrag(2, 12, 0)).toBe(true)
  })
  it('leaves upward moves, sideways moves and scrolled lists alone', () => {
    expect(startsSheetDrag(0, -12, null)).toBe(false)
    expect(startsSheetDrag(14, 10, null)).toBe(false)
    expect(startsSheetDrag(0, 12, 120)).toBe(false)
  })
})

// Reduce Motion on, so a closing release calls onClose at once (no spring frames in jsdom).
let reduce = true
beforeEach(() => {
  reduce = true
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced-motion') ? reduce : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }))
  window.matchMedia = globalThis.matchMedia
})
afterEach(() => { vi.unstubAllGlobals() })

const touch = (y: number, x = 100) => ({ touches: [{ clientX: x, clientY: y }] })

function drag(el: Element, from: number, to: number, x = 100) {
  fireEvent.touchStart(el, touch(from, x))
  fireEvent.touchMove(el, touch(from + 10, x))
  fireEvent.touchMove(el, touch(to, x))
  fireEvent.touchEnd(el, { touches: [] })
}

describe('sheetDragVelocity', () => {
  it('reads a flick that slows in its last frame as fast (founder iPhone 2026-12-13)', () => {
    // The real touch samples of the 70 px flick that stayed open: last frame alone is ~290 px/s.
    const moves = [[0, 4], [13, 15], [29, 27], [46, 39], [63, 50], [79, 61], [96, 66]]
    const samples: Array<{ y: number; t: number }> = []
    for (const [t, y] of moves) {
      samples.push({ y, t })
      while (samples.length > 2 && t - samples[1].t >= SHEET_VELOCITY_WINDOW_MS) samples.shift()
    }
    expect(sheetDragVelocity(samples)).toBeGreaterThan(SHEET_CLOSE_VELOCITY)
  })

  it('is 0 with fewer than two samples', () => {
    expect(sheetDragVelocity([{ y: 10, t: 0 }])).toBe(0)
  })
})

describe('BottomSheet drag to close (founder 2026-12-13: the country sheet would not swipe down)', () => {
  it('a downward swipe on the sheet closes it', () => {
    const onClose = vi.fn()
    render(<BottomSheet open onClose={onClose} ariaLabel="Choose a country"><p>Albania</p></BottomSheet>)
    drag(screen.getByText('Albania'), 300, 600)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closing by swipe drops the keyboard with the sheet (blurs its text field)', () => {
    const onClose = vi.fn()
    render(<BottomSheet open onClose={onClose} ariaLabel="About"><textarea aria-label="bio" /></BottomSheet>)
    const box = screen.getByLabelText('bio')
    box.focus()
    expect(document.activeElement).toBe(box)
    drag(box, 300, 600)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.activeElement).not.toBe(box)
  })

  it('a drag that springs back still drops the keyboard (blurs at drag start)', () => {
    reduce = false
    const onClose = vi.fn()
    render(<BottomSheet open onClose={onClose} ariaLabel="About"><textarea aria-label="bio" /></BottomSheet>)
    const box = screen.getByLabelText('bio')
    box.focus()
    fireEvent.touchStart(box, touch(300))
    fireEvent.touchMove(box, touch(312))
    expect(document.activeElement).not.toBe(box)
    fireEvent.touchEnd(box, { touches: [] })
  })

  it('an upward swipe does nothing', () => {
    const onClose = vi.fn()
    render(<BottomSheet open onClose={onClose} ariaLabel="Sheet"><p>Row</p></BottomSheet>)
    drag(screen.getByText('Row'), 600, 300)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a list scrolled down scrolls back first instead of closing the sheet', () => {
    const onClose = vi.fn()
    render(
      <BottomSheet open onClose={onClose} ariaLabel="Sheet">
        <ul data-testid="list" style={{ overflowY: 'auto' }}><li>Zambia</li></ul>
      </BottomSheet>,
    )
    const list = screen.getByTestId('list')
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 2000 })
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 400 })
    list.scrollTop = 300
    drag(screen.getByText('Zambia'), 300, 600)
    expect(onClose).not.toHaveBeenCalled()
    list.scrollTop = 0
    drag(screen.getByText('Zambia'), 300, 600)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
