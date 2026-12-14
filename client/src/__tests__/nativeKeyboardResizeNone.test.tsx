import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, render } from '@testing-library/react'
import { __setNativeKeyboardForTest, useAppKeyboardVar } from '@/hooks/useKeyboardInset'
import { useSafeArea } from '@/hooks/useSafeArea'

// Issue 841: the iOS app runs Keyboard.resize 'none', so the web view keeps its
// full height and the visual viewport never moves. The plugin's will-show /
// will-hide heights are the only keyboard measure; these surfaces follow them.
const kbEvent = (name: string, height?: number) => {
  const e = new Event(name) as Event & { keyboardHeight?: number }
  if (height !== undefined) e.keyboardHeight = height
  window.dispatchEvent(e)
}
const cssVar = (name: string) => document.documentElement.style.getPropertyValue(name)

function Chat() { useSafeArea(); return null }
function AppRoot() { useAppKeyboardVar(); return null }

describe('iOS app keyboard with the web view at full height (issue 841)', () => {
  beforeEach(() => {
    // Reduce Motion: the spring jumps to its target, so each event is one frame here.
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    __setNativeKeyboardForTest(true)
  })
  afterEach(() => { __setNativeKeyboardForTest(false) })

  it('lifts the chat composer by the keyboard height from will-show, and drops it on will-hide', () => {
    const { unmount } = render(<Chat />)
    expect(cssVar('--chat-keyboard-inset')).toBe('0px')
    act(() => kbEvent('keyboardWillShow', 336))
    expect(cssVar('--chat-keyboard-inset')).toBe('336px')
    expect(cssVar('--chat-viewport-offset-top')).toBe('0px')
    act(() => kbEvent('keyboardWillHide'))
    expect(cssVar('--chat-keyboard-inset')).toBe('0px')
    unmount()
    expect(cssVar('--chat-keyboard-inset')).toBe('')
  })

  it('exposes the keyboard to form bottom bars as --app-keyboard-inset', () => {
    const { unmount } = render(<AppRoot />)
    act(() => kbEvent('keyboardWillShow', 300))
    expect(cssVar('--app-keyboard-inset')).toBe('300px')
    act(() => kbEvent('keyboardWillShow', 44))
    // The QuickType bar alone is not a keyboard.
    expect(cssVar('--app-keyboard-inset')).toBe('0px')
    unmount()
    expect(cssVar('--app-keyboard-inset')).toBe('')
  })
})
