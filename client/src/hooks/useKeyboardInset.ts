import { useEffect, useState, type RefObject } from 'react'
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
// rides up with the keyboard from the first frame. Since 2026-12-14 the app
// runs with resize 'none' (issue 841: the shrink made WebKit paint a stale
// page frame over closing sheets), so the web view never shrinks and the
// inset is the keyboard. The shrink hand-over (inset = keyboard − shrink)
// stays for a build that still shrinks. visualViewport stays the web fallback.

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

/** True in the iOS app, where the keyboard plugin reports the keyboard. */
export function isNativeIOSKeyboard(): boolean {
  return nativeIOS || forceNative
}

/**
 * iOS app: calls `onFrame` with the keyboard's height as it moves (sprung
 * from the plugin's will-show / will-hide heights, the same motion as
 * useKeyboardInset) and its final height, outside React so a full-screen
 * view can follow it per frame without re-rendering. Returns the unsubscribe.
 * Since 2026-12-14 the web view keeps its full height under the keyboard
 * (Keyboard.resize 'none', issue 841): this is the only keyboard measure
 * there, visualViewport doesn't change.
 */
export function watchNativeKeyboard(onFrame: (height: number, target: number) => void): () => void {
  installNativeKeyboard()
  const value = springValue(keyboardTarget, (x) => onFrame(Math.max(0, Math.round(x)), keyboardTarget))
  const onChange = () => { if (value.target !== keyboardTarget) animateSpring(value, keyboardTarget, SPRING.keyboard) }
  listeners.add(onChange)
  onFrame(keyboardTarget, keyboardTarget)
  return () => { listeners.delete(onChange); stopSpring(value) }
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

/** The screen's own bottom bar (`data-keyboard-bar`), which rides on the
 *  keyboard: a focused field has to clear it too. */
function keyboardBar(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-keyboard-bar]')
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
    if (typeof window === 'undefined') return
    if (isNativeIOSKeyboard()) return revealAboveNativeKeyboard()
    const viewport = window.visualViewport
    if (!viewport) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onFocus = (event: FocusEvent) => {
      const el = event.target
      if (!(el instanceof HTMLElement) || !el.matches(EDITABLE)) return
      clearTimeout(timer)
      // Wait for the keyboard animation, then measure.
      timer = setTimeout(() => {
        if (document.activeElement !== el) return
        // A screen with its own bottom bar reveals its fields itself, above
        // the bar; two scrolls at once would stop each other halfway.
        if (keyboardBar() && !inFixedLayer(el)) return
        const visibleBottom = viewport.offsetTop + viewport.height
        const { top, bottom } = el.getBoundingClientRect()
        if (bottom > visibleBottom - 8 || top < viewport.offsetTop) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, 350)
    }
    document.addEventListener('focusin', onFocus)
    return () => { clearTimeout(timer); document.removeEventListener('focusin', onFocus) }
  }, [])
}

/** Inside a sheet, dialog or other fixed layer: it lifts itself. */
function inFixedLayer(el: HTMLElement): boolean {
  if (el.closest('[role="dialog"]')) return true
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (getComputedStyle(p).position === 'fixed') return true
  }
  return false
}

/** Instant, frame by frame with the keyboard: the page's CSS smooth
 *  scrolling would trail it. */
function scrollUpBy(parent: HTMLElement | null, by: number): void {
  if (parent) parent.scrollTo({ top: parent.scrollTop + by, behavior: 'instant' })
  else window.scrollTo({ top: window.scrollY + by, behavior: 'instant' })
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p)
    if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

/**
 * Which line of a field must stay above the keyboard (fault 93, 2026-12-31).
 * A field that fits in the space is shown whole, as before. A text taller than
 * the space follows the line being written: its end may be far below it.
 */
export function fieldOrCaret(top: number, bottom: number, caretBottom: number | null, space: number): number {
  if (caretBottom === null || bottom - top <= space) return bottom
  return Math.max(top, Math.min(bottom, caretBottom))
}

const MIRRORED = ['boxSizing', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'textIndent', 'tabSize',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'] as const

/** The bottom of the line with the caret, in viewport pixels. A copy of the
 *  text up to the caret, laid out with the box's own type, gives its height. */
function caretBottomOf(el: HTMLTextAreaElement): number | null {
  try {
    const cs = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const mirror = document.createElement('div')
    for (const k of MIRRORED) mirror.style[k] = cs[k]
    Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', pointerEvents: 'none', left: '-9999px', top: '0', height: 'auto', width: `${box.width}px`, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' })
    mirror.textContent = `${el.value.slice(0, el.selectionEnd ?? el.value.length)}\u200b`
    document.body.appendChild(mirror)
    const height = mirror.offsetHeight
    mirror.remove()
    return box.top + height - (parseFloat(cs.paddingBottom) || 0) - (parseFloat(cs.borderBottomWidth) || 0) - el.scrollTop
  } catch {
    return null
  }
}

/** What must sit above `limit` (the keyboard's top edge, with its margin). */
function bottomToReveal(el: HTMLElement, limit: number): number {
  const box = el.getBoundingClientRect()
  if (!(el instanceof HTMLTextAreaElement)) return box.bottom
  return fieldOrCaret(box.top, box.bottom, caretBottomOf(el), limit - (scrollParent(el)?.getBoundingClientRect().top ?? 0))
}

/** iOS app: a focused page field the keyboard would cover scrolls up with
 *  the keyboard as it rises; and while typing, a growing text box
 *  (the Home post composer) keeps its last line above the keyboard: WebKit
 *  doesn't know about the keyboard here, so it won't (issue 841). */
function revealAboveNativeKeyboard(): () => void {
  let keyboard = 0
  const keepAbove = (el: EventTarget | null) => {
    if (keyboard === 0 || !(el instanceof HTMLElement) || !el.matches(EDITABLE)) return
    requestAnimationFrame(() => {
      const limit = window.innerHeight - keyboard - 12 - (inFixedLayer(el) ? 0 : keyboardBar()?.offsetHeight ?? 0)
      const over = bottomToReveal(el, limit) - limit
      if (over <= 0) return
      const parent = scrollParent(el)
      scrollUpBy(parent, over)
    })
  }
  const onInput = (event: Event) => keepAbove(event.target)
  // The caret moved without typing (a tap lower in a long text, with the keyboard up).
  const onSelection = () => { if (document.activeElement instanceof HTMLTextAreaElement) keepAbove(document.activeElement) }
  document.addEventListener('input', onInput)
  document.addEventListener('selectionchange', onSelection)
  let shown = 0
  const stop = watchNativeKeyboard((_height, target) => {
    keyboard = target
    if (target === shown) return
    const rising = target > shown
    shown = target
    if (!rising) return
    // Once per keyboard move, as it starts: one smooth scroll that brings a
    // covered page field above where the keyboard will end, the way iOS
    // reveals a field. Scrolling a step each frame let WebKit's visual and
    // layout viewports part and the header jolt (iPhone 16, 2026-12-14).
    // Fields in sheets and the chat are lifted by their own container.
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || !el.matches(EDITABLE) || inFixedLayer(el)) return
    // The room below the page must exist before measuring and before the
    // scroll, or it clamps: a field that ends its own scroller (the
    // opportunity form, fault 93) has nowhere to go without it.
    document.documentElement.style.setProperty('--app-keyboard-room', `${target}px`)
    void document.documentElement.scrollHeight
    const limit = window.innerHeight - target - 16 - (keyboardBar()?.offsetHeight ?? 0)
    const over = bottomToReveal(el, limit) - limit
    if (over <= 0) return
    const parent = scrollParent(el)
    if (parent) parent.scrollTo({ top: parent.scrollTop + over, behavior: 'smooth' })
    else window.scrollTo({ top: window.scrollY + over, behavior: 'smooth' })
  })
  return () => { stop(); document.removeEventListener('input', onInput); document.removeEventListener('selectionchange', onSelection) }
}

/** How far `box` must scroll for `el` to clear its bottom edge, or the buttons
 *  pinned there (`data-sheet-footer`). Never so far that the top of the field
 *  goes under the pinned title (`data-sheet-header`). */
function hiddenBy(el: HTMLElement, box: HTMLElement): number {
  const edge = box.getBoundingClientRect()
  const field = el.getBoundingClientRect()
  const footer = box.querySelector<HTMLElement>('[data-sheet-footer]')
  if (footer?.contains(el)) return 0
  const header = box.querySelector<HTMLElement>('[data-sheet-header]')
  // A search with its results under it: its label goes to the top, so the
  // results get all the room there is (the pinned buttons hide, globals.css).
  const search = el.closest<HTMLElement>('[data-sheet-search]')
  if (search) return search.getBoundingClientRect().top - 12 - (header ? header.getBoundingClientRect().bottom : edge.top)
  const bottom = footer ? footer.getBoundingClientRect().top : edge.bottom
  const top = header ? header.getBoundingClientRect().bottom : edge.top
  // Above pinned buttons, room for the one line under the field too (a counter, an error).
  return Math.min(field.bottom + (footer ? 36 : 12) - bottom, field.top - 12 - top)
}

/** A sheet or dialog whose form scrolls between a fixed title and the
 *  keyboard: the form gets shorter as the keyboard rises, so the field being
 *  typed in is kept inside what is left. Also when the next field is tapped
 *  with the keyboard already up: nothing changes size then. */
export function useKeepFocusedFieldInside(scroller: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const box = scroller.current
    if (!active || !box || typeof ResizeObserver === 'undefined') return
    const keep = () => {
      const el = document.activeElement
      if (!(el instanceof HTMLElement) || !el.matches(EDITABLE) || !box.contains(el)) return
      const over = hiddenBy(el, box)
      if (over > 0) scrollUpBy(box, over)
    }
    let frame = 0
    const onFocus = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(keep) }
    const observer = new ResizeObserver(keep)
    observer.observe(box)
    box.addEventListener('focusin', onFocus)
    return () => { observer.disconnect(); cancelAnimationFrame(frame); box.removeEventListener('focusin', onFocus) }
  }, [scroller, active])
}

/**
 * Mounted once in App. iOS app: exposes the keyboard's moving height as
 * --app-keyboard-inset on the root, so a bottom bar on a screen with text
 * fields (bottom: var(--app-keyboard-inset, 0px)) rides up with the keyboard
 * and the page gets that much room below its last field (globals.css), and
 * puts the page back where it was when the keyboard goes down.
 * The web view no longer shrinks under it (issue 841). Elsewhere it stays 0:
 * the browser handles its own keyboard.
 */
export function useAppKeyboardVar(): void {
  useEffect(() => {
    if (typeof document === 'undefined' || !isNativeIOSKeyboard()) return
    const root = document.documentElement
    // Where the page was before a field took the keyboard: iOS scrolls (or
    // pans) the page to show a field the keyboard covers, and the page comes
    // back here, with the keyboard, when it goes down (UX review 2026-12-14).
    let before: number | null = null
    let up = 0
    let room = 0
    let settle = 0
    const setRoom = (px: number) => {
      if (px === room) return
      room = px
      root.style.setProperty('--app-keyboard-room', `${px}px`)
    }
    const onFocus = () => { if (!up) before = window.scrollY }
    document.addEventListener('focusin', onFocus)
    const stop = watchNativeKeyboard((height, target) => {
      root.style.setProperty('--app-keyboard-inset', `${height}px`)
      if (target > 0) {
        cancelAnimationFrame(settle)
        up = target
        // All the room at once as the keyboard starts up: a page scrolled
        // into it never hits the end and jumps.
        setRoom(Math.max(room, target))
        return
      }
      if (!up) { setRoom(Math.min(room, height)); return }
      up = 0
      const to = before
      before = null
      if (to === null || Math.abs(window.scrollY - to) < 2) { setRoom(height); return }
      // One smooth scroll back to where the page was, as the keyboard goes
      // down. The room stays until the page is back, so nothing clamps it.
      window.scrollTo({ top: to, behavior: 'smooth' })
      const t0 = performance.now()
      const wait = () => {
        if (Math.abs(window.scrollY - to) < 1 || performance.now() - t0 > 900) setRoom(0)
        else settle = requestAnimationFrame(wait)
      }
      settle = requestAnimationFrame(wait)
    })
    return () => {
      stop()
      cancelAnimationFrame(settle)
      document.removeEventListener('focusin', onFocus)
      root.style.removeProperty('--app-keyboard-inset')
      root.style.removeProperty('--app-keyboard-room')
    }
  }, [])
}
