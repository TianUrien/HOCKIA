import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fieldOrCaret } from '@/hooks/useKeyboardInset'

describe('fault 93: which line of a field stays above the keyboard', () => {
  it('a field that fits in the space is shown whole, as before', () => {
    // 120 tall, 400 of space: its bottom, wherever the caret is.
    expect(fieldOrCaret(300, 420, 330, 400)).toBe(420)
  })
  it('a text taller than the space follows the line being written', () => {
    // 30 lines: 700 tall in 380 of space, caret in the middle.
    expect(fieldOrCaret(100, 800, 430, 380)).toBe(430)
    // Caret at the end: the end of the text.
    expect(fieldOrCaret(100, 800, 790, 380)).toBe(790)
  })
  it('never points outside the field, and falls back to its bottom with no caret', () => {
    expect(fieldOrCaret(100, 800, 900, 380)).toBe(800)
    expect(fieldOrCaret(100, 800, 20, 380)).toBe(100)
    expect(fieldOrCaret(100, 800, null, 380)).toBe(800)
  })
})

describe('fault 93: the keyboard room goes to the page\'s own scroller', () => {
  const css = readFileSync('src/globals.css', 'utf8')
  const form = readFileSync('src/components/club/PostRoleScreen.tsx', 'utf8')
  it('the opportunity form marks its scroller, and the styles give it the room and take it from the document', () => {
    expect(form).toMatch(/ref=\{scrollRef\} data-keyboard-scroller/)
    expect(css).toMatch(/\[data-keyboard-scroller\]::after\s*\{[^}]*height:\s*var\(--app-keyboard-room, 0px\)/)
    expect(css).toMatch(/:root:has\(\[data-keyboard-scroller\]\) #root::after\s*\{\s*height:\s*0;/)
  })
  it('the bottom bar, a sibling after the scroller, rides on the keyboard unless the keyboard is for the scroller or a sheet', () => {
    // Sibling order matters to the rule: scroller first, then the bar, same parent.
    expect(form.indexOf('data-keyboard-scroller')).toBeLessThan(form.indexOf('<div data-keyboard-rider className="shrink-0 border-t'))
    expect(form).toMatch(/<div data-keyboard-rider className="shrink-0 border-t/)
    const rule = css.slice(css.indexOf("body:not(:has([role='dialog']:not([aria-modal='false']))) [data-keyboard-scroller]:not(:focus-within) ~ [data-keyboard-rider]"))
    // Never below its place with no keyboard; 12 px stay between the button and the keyboard.
    // An idle dialog left in the page (the captcha host after a sign-in) must not hold the bar down.
    expect(css.indexOf("body:not(:has([role='dialog']:not([aria-modal='false'])))")).toBeGreaterThan(-1)
    expect(readFileSync('src/lib/captcha.ts', 'utf8')).toContain("host.setAttribute('aria-modal', open ? 'true' : 'false')")
    expect(rule).toContain('transform: translateY(min(0px, calc(max(env(safe-area-inset-bottom, 0px), 0.75rem) - 0.75rem - var(--app-keyboard-inset, 0px))));')
    // Not tied to the focus being in the bar: a tap on the bar's own button must not drop it.
    expect(css).not.toContain('[data-keyboard-rider]:focus-within')
  })
})
