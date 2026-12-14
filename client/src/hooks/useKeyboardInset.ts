import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { KEYBOARD_MIN_PX } from '@/hooks/useSafeArea'
import { SPRING, animateSpring, springValue, stopSpring } from '@/lib/spring'

export interface KeyboardInset {
  /** Keyboard height in px: lift bottom-anchored UI by this much. 0 when no keyboard. */
  inset: number
  /** Height of what's visible above the keyboard (iOS may also pan the page). 0 when no keyboard. */
  visible: number
  /** iOS app only: the keyboard's height on screen, moving with it, and the
   *  full web view height. A container pinned to `screen` px tall (not
   *  inset-0) and lifted by `keyboard` never moves when the web view
   *  shrinks, so it needs no hand-over. 0 when not in the app. */
  keyboard: number
  screen: number
  /** iOS app only: the height left above the keyboard once it has finished
   *  rising (the target, not the moving value). 0 otherwise. */
  settled: number
}

const NONE: KeyboardInset = { inset: 0, visible: 0, keyboard: 0, screen: 0, settled: 0 }

// ── Native iOS ─────────────────────────────────────────────────────────────
// With Keyboard.resize 'native' the plugin shrinks the WKWebView only 0.2 s
// AFTER the keyboard animation ends, and visualViewport reports the keyboard
// late too: a sheet with a text field sat under the rising keyboard for
// ~0.4 s, then jumped (founder's recording 2026-12-13). The plugin announces
// the final height on `keyboardWillShow`, before the animation, so the inset
// rides up with the keyboard from the first frame; once the web view shrinks,
// the inset hands over to it (inset = keyboard − shrink), so nothing moves
// twice. visualViewport stays the web fallback.

const nativeIOS = (() => {
  try { return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios' } catch { return false }
})()

let keyboardTarget = 0
let fullHeight = 0
const listeners = new Set<() => void>()
let installed = false
let probe: HTMLElement | null = null

/** The laid-out height of a fixed, full-screen box: what a sheet's container
 *  really spans. window.innerHeight changes a few frames before WebKit lays
 *  the shrunk web view out; handing over on innerHeight dropped the sheet
 *  under the keyboard for ~3 frames (simulator, 2026-12-13). */
function layoutHeight(): number {
  if (typeof document === 'undefined') return 0
  if (!probe || !probe.isConnected) {
    probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none'
    document.body.appendChild(probe)
  }
  return probe.getBoundingClientRect().height || window.innerHeight
}

function installNativeKeyboard(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  fullHeight = layoutHeight()
  const notify = () => listeners.forEach((fn) => fn())
  window.addEventListener('keyboardWillShow', (e) => {
    const h = Number((e as Event & { keyboardHeight?: number }).keyboardHeight) || 0
    keyboardTarget = h > KEYBOARD_MIN_PX ? h : 0
    notify()
  })
  window.addEventListener('keyboardWillHide', () => { keyboardTarget = 0; notify() })
  // A rotation changes the full height for real: learn it again once laid out.
  window.addEventListener('orientationchange', () => {
    setTimeout(() => { if (keyboardTarget === 0) { fullHeight = layoutHeight(); notify() } }, 300)
  })
  window.addEventListener('resize', () => {
    // The web view's new size reaches layout a few frames after this event:
    // re-measure each frame for a moment so the hand-over lands on that frame.
    let frames = 0
    const follow = () => {
      // Only grows here: while the keyboard drops, the web view grows a few
      // frames late, and a smaller reading would lift the sheet again.
      if (keyboardTarget === 0) fullHeight = Math.max(fullHeight, layoutHeight())
      notify()
      if (++frames < 20) requestAnimationFrame(follow)
    }
    follow()
  })
}

let forceNative = false
/** Test hook: the native iOS path, with a fresh keyboard state. */
export function __setNativeKeyboardForTest(on: boolean): void {
  forceNative = on
  keyboardTarget = 0
  fullHeight = 0
  installed = false
}

function useNativeKeyboardInset(active: boolean, enabled: boolean): KeyboardInset {
  const [state, setState] = useState<KeyboardInset>(NONE)
  useEffect(() => {
    if (!enabled) return
    if (!active) { setState(NONE); return }
    installNativeKeyboard()
    let shown = keyboardTarget
    const paint = () => {
      const height = layoutHeight()
      const shrink = Math.max(0, fullHeight - height)
      const inset = Math.max(0, Math.round(shown - shrink))
      const keyboard = Math.max(0, Math.round(shown))
      const settled = keyboardTarget > 0 ? Math.round(fullHeight - keyboardTarget) : Math.round(fullHeight)
      const next = keyboard > 0 ? { inset, visible: Math.round(fullHeight - keyboard), keyboard, screen: Math.round(fullHeight), settled } : NONE
      setState((prev) => (prev.inset === next.inset && prev.visible === next.visible && prev.keyboard === next.keyboard && prev.screen === next.screen && prev.settled === next.settled ? prev : next))
    }
    const value = springValue(shown, (x) => { shown = x; paint() })
    const onChange = () => {
      if (value.target !== keyboardTarget) animateSpring(value, keyboardTarget, SPRING.keyboard)
      paint()
    }
    listeners.add(onChange)
    paint()
    return () => { listeners.delete(onChange); stopSpring(value) }
  }, [active, enabled])
  return state
}

// ── Web ────────────────────────────────────────────────────────────────────

function useViewportKeyboardInset(active: boolean, enabled: boolean): KeyboardInset {
  const [state, setState] = useState<KeyboardInset>(NONE)
  useEffect(() => {
    const viewport = typeof window === 'undefined' ? undefined : window.visualViewport
    if (!enabled) return
    if (!active || !viewport) { setState(NONE); return }
    const update = () => {
      const raw = window.innerHeight - viewport.height - Math.max(0, viewport.offsetTop)
      const next = raw > KEYBOARD_MIN_PX ? { inset: Math.round(raw), visible: Math.round(viewport.height), keyboard: 0, screen: 0, settled: 0 } : NONE
      setState((prev) => (prev.inset === next.inset && prev.visible === next.visible ? prev : next))
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [active, enabled])
  return state
}

/**
 * The on-screen keyboard while `active`. On the web, the VisualViewport
 * measure (iOS Safari overlays the keyboard on the layout viewport). In the
 * iOS app, the keyboard plugin's will-show/will-hide heights, sprung so a
 * sheet moves with the keyboard. Local state, not the chat's CSS variables.
 * Anything fixed to the bottom (a sheet with a text field) lifts itself by
 * `inset` and fits in `visible`.
 */
export function useKeyboardInset(active: boolean): KeyboardInset {
  const native = nativeIOS || forceNative
  const fromNative = useNativeKeyboardInset(active, native)
  const fromViewport = useViewportKeyboardInset(active, !native)
  return native ? fromNative : fromViewport
}

const EDITABLE = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, select, [contenteditable="true"]'

/**
 * Safety net, mounted once in App: when a focused field ends up under the
 * on-screen keyboard (iOS doesn't always pan to fields inside fixed modals),
 * scroll it to the middle of what's visible. A field already in view, like
 * the chat composer the chat lifts itself, is left alone.
 */
export function useRevealFocusedField(): void {
  useEffect(() => {
    const viewport = typeof window === 'undefined' ? undefined : window.visualViewport
    if (!viewport) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onFocus = (event: FocusEvent) => {
      const el = event.target
      if (!(el instanceof HTMLElement) || !el.matches(EDITABLE)) return
      clearTimeout(timer)
      // Wait for the keyboard animation, then measure.
      timer = setTimeout(() => {
        if (document.activeElement !== el) return
        const visibleBottom = viewport.offsetTop + viewport.height
        const { top, bottom } = el.getBoundingClientRect()
        if (bottom > visibleBottom - 8 || top < viewport.offsetTop) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, 350)
    }
    document.addEventListener('focusin', onFocus)
    return () => { clearTimeout(timer); document.removeEventListener('focusin', onFocus) }
  }, [])
}
