import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { __setNativeKeyboardForTest } from '@/hooks/useKeyboardInset'

// jsdom has no VisualViewport: a minimal one we can resize like iOS does when the keyboard opens.
class FakeViewport extends EventTarget {
  height = 800
  offsetTop = 0
}
let viewport: FakeViewport

beforeEach(() => {
  viewport = new FakeViewport()
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
})
afterEach(() => {
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined })
})

const root = () => screen.getByRole('dialog').parentElement as HTMLElement

describe('BottomSheet above the keyboard (goal "Other…", founder 2026-11-06)', () => {
  it('lifts the sheet by the keyboard height so its text field stays in view', () => {
    render(<BottomSheet open onClose={() => {}} ariaLabel="Your goal"><textarea aria-label="goal" /></BottomSheet>)
    expect(root().style.paddingBottom).toBe('')
    act(() => { viewport.height = 460; viewport.dispatchEvent(new Event('resize')) })
    expect(root().style.paddingBottom).toBe('340px')
    expect(screen.getByRole('dialog').style.maxHeight).toBe('calc(448px - env(safe-area-inset-top))')
    act(() => { viewport.height = 800; viewport.dispatchEvent(new Event('resize')) })
    expect(root().style.paddingBottom).toBe('')
  })

  it('ignores small viewport changes (the URL bar, not a keyboard)', () => {
    render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>hi</p></BottomSheet>)
    act(() => { viewport.height = 740; viewport.dispatchEvent(new Event('resize')) })
    expect(root().style.paddingBottom).toBe('')
  })
})

describe('BottomSheet rides the iOS keyboard in the app (design spec 2026-12-13)', () => {
  const kbEvent = (name: string, height?: number) => {
    const e = new Event(name) as Event & { keyboardHeight?: number }
    if (height !== undefined) e.keyboardHeight = height
    window.dispatchEvent(e)
  }
  beforeEach(() => {
    // Reduce Motion: the spring jumps to its target, so each step is one frame here.
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) })
    __setNativeKeyboardForTest(true)
  })
  afterEach(() => { __setNativeKeyboardForTest(false) })

  it('lifts on keyboardWillShow, before the web view shrinks, and the shrink never moves it', () => {
    render(<BottomSheet open onClose={() => {}} ariaLabel="About"><textarea aria-label="bio" /></BottomSheet>)
    expect(root().style.paddingBottom).toBe('')
    act(() => kbEvent('keyboardWillShow', 336))
    // Pinned to the full screen height, lifted by the keyboard.
    expect(root().style.paddingBottom).toBe('336px')
    expect(root().style.height).toBe('800px')
    // Sized for the settled keyboard from the first frame: content in
    // --sheet-vh does not resize when the web view shrinks.
    const dialog = screen.getByRole('dialog')
    expect(dialog.style.maxHeight).toBe('calc(452px - env(safe-area-inset-top))')
    expect(dialog.style.getPropertyValue('--sheet-vh')).toBe('4.64px')
    // 0.2 s after the animation the plugin shrinks the web view by the keyboard height.
    act(() => { Object.defineProperty(window, 'innerHeight', { configurable: true, value: 464 }); window.dispatchEvent(new Event('resize')) })
    expect(root().style.paddingBottom).toBe('336px')
    expect(root().style.height).toBe('800px')
    expect(dialog.style.getPropertyValue('--sheet-vh')).toBe('4.64px')
    act(() => kbEvent('keyboardWillHide'))
    act(() => { Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 }); window.dispatchEvent(new Event('resize')) })
    expect(root().style.paddingBottom).toBe('')
    expect(root().style.height).toBe('')
  })

  it('ignores the QuickType bar height', () => {
    render(<BottomSheet open onClose={() => {}} ariaLabel="Sheet"><p>hi</p></BottomSheet>)
    act(() => kbEvent('keyboardWillShow', 44))
    expect(root().style.paddingBottom).toBe('')
  })
})
