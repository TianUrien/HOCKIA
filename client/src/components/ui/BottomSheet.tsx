import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { InSheetContext } from '@/components/ui/sheetContext'
import type { CSSProperties, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isTopFocusTrap, useFocusTrap } from '@/hooks/useFocusTrap'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import { cn } from '@/lib/utils'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useSquircle } from '@/lib/squircle'
import { useKeepFocusedFieldInside, useKeyboardInset } from '@/hooks/useKeyboardInset'
import { SPRING, animateSpring, prefersReducedMotion, springValue, stopSpring } from '@/lib/spring'
import { SHEET_CLOSE_EASING, SHEET_OVERSHOOT_PX, SHEET_SHADOW_PX, slideOutGhost, springToward } from '@/lib/sheetGhost'
import type { SpringValue } from '@/lib/spring'
import { SHEET_DRAG_SLOP, SHEET_VELOCITY_WINDOW_MS, sheetDragVelocity, scrollerWithin, sheetDragCloses, startsSheetDrag } from '@/lib/sheetDrag'

interface BottomSheetProps {
  open: boolean
  onClose: () => void
  ariaLabel: string
  children: ReactNode
  /** Buttons that stay in sight at the bottom while the content scrolls. A fade above them says there is more. */
  footer?: ReactNode
  className?: string
  /** 'panel': focus the sheet itself on open, not its first button — for
   *  sheets that open by themselves (no tap), so no focus ring shows on the
   *  primary action. Keyboard users still Tab straight into it. */
  initialFocus?: 'first' | 'panel'
}

/**
 * Half-sheet from the bottom (Figma "sheet": 28 pt continuous top corners —
 * founder ruling 2026-10-11 — grab handle,
 * scrim). Used by Share, Apply, Filters and Member preview. Full width on
 * phones; on wider screens it floats centred with the same shape so desktop
 * keeps one visual language.
 */
export function BottomSheet({ open, onClose, ariaLabel, children, footer, className, initialFocus = 'first' }: BottomSheetProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  // Closing slides down (UX lead, 2026-12-13): after `open` turns false the
  // sheet stays mounted, with the children it last had, until the close
  // spring is out of sight. A drag that already took it off screen skips it.
  const [present, setPresent] = useState(open)
  if (open && !present) setPresent(true)
  const openRef = useRef(open)
  openRef.current = open
  const lastChildren = useRef(children)
  if (open) lastChildren.current = children
  const lastFooter = useRef(footer)
  if (open) lastFooter.current = footer
  /** Where the panel sits now, px below its rest position. */
  const offsetRef = useRef(0)
  /** The drag already moved it off screen: unmount without a second slide. */
  const offscreenRef = useRef(false)
  useFocusTrap({ containerRef: panelRef, isActive: open, initialFocusRef: initialFocus === 'panel' ? panelRef : undefined })
  useBodyScrollLock(open)
  // Continuous corners: top only on phones, all four where it floats centred.
  const floating = useMediaQuery('(min-width: 640px)')
  // iOS lays the keyboard over the page: lift the sheet so a text field in it stays in view.
  // `present`, not `open`: a closing sheet follows the keyboard down.
  const kb = useKeyboardInset(present)
  // The sheet gets shorter as the keyboard rises: the field being typed in stays in view.
  const scrollerRef = useRef<HTMLDivElement>(null)
  useKeepFocusedFieldInside(scrollerRef, open)
  // iOS app: pinned to the full screen height and lifted with the keyboard as
  // it moves, so the web view shrinking under it never moves the sheet
  // (design spec 2026-12-13). Web: lifted by the visual-viewport inset.
  // Content sized in viewport units must use --sheet-vh instead of dvh
  // (`max-h-[calc(var(--sheet-vh,1dvh)*50)]`): dvh changes when the web view
  // shrinks, 0.2 s after the keyboard, and the sheet would resize then;
  // --sheet-vh is already the settled height while the keyboard rises.
  const sheetFrame: CSSProperties | undefined = kb.keyboard
    ? { height: kb.screen, bottom: 'auto', paddingBottom: kb.keyboard }
    : kb.inset ? { paddingBottom: kb.inset } : undefined
  const kbScreenRef = useRef(0)
  kbScreenRef.current = kb.screen
  // While closing, the layout is frozen at its last open frame: the real
  // keyboard drops faster than the sheet starts to move, and the page showed
  // through between them (UX review, 2026-12-13). The frame fills the screen,
  // the panel's white grows down over the keyboard's place, and the slide
  // carries it all off.
  const closeLayoutRef = useRef<{ screen: number; lift: number; panelPad: number; height: number; vh: string } | null>(null)
  if (open) closeLayoutRef.current = null
  const frozen = closeLayoutRef.current
  // The layout of the last open frame, recorded while open. Measured at close
  // start it was already the next layout: the keyboard hide and the owner's
  // re-render had reflowed the panel, and on an iPhone 16 the page showed
  // for one frame where its bottom had been (UX review, 2026-12-14).
  const openLayoutRef = useRef<{ screen: number; lift: number; panelPad: number; height: number; vh: string } | null>(null)
  useLayoutEffect(() => {
    if (!open || floating) return
    const panel = panelRef.current
    const frame = panel?.parentElement
    if (!panel || !frame) return
    const record = () => {
      openLayoutRef.current = {
        screen: Math.max(window.innerHeight, kbScreenRef.current),
        lift: parseFloat(getComputedStyle(frame).paddingBottom) || 0,
        panelPad: parseFloat(getComputedStyle(panel).paddingBottom) || 0,
        height: panel.getBoundingClientRect().height,
        vh: panel.style.getPropertyValue('--sheet-vh'),
      }
    }
    record()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(record)
    ro.observe(panel, { box: 'border-box' })
    ro.observe(frame) // its lift is padding: that changes the content box
    return () => ro.disconnect()
  })
  const floatingRef = useRef(floating)
  floatingRef.current = floating
  useSquircle(panelRef, floating ? 28 : { tl: 28, tr: 28 }, 0.6, present)

  // Lets other floating UI (SettingsSheet, popovers, old toasts) close
  // themselves. Once per opening: said again on every redraw of the owner, it
  // wiped the message an action inside the sheet had just raised (comments,
  // iPhone review 2026-12-20).
  useEffect(() => {
    if (open) document.dispatchEvent(new Event('hockia:overlay-opened'))
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Another overlay (lightbox, sign-in sheet) is open on top: its own
      // Escape closes it; this sheet stays.
      if (!isTopFocusTrap(panelRef.current)) return
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Open with the sheet spring (Motion spec: response 0.48, damping 0.86):
  // the panel rises from below its own height while the scrim fades in.
  // Reduce Motion lands instantly (lib/spring).
  const scrimRef = useRef<HTMLDivElement>(null)
  const openSpring = useRef<SpringValue | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const panel = panelRef.current
    const scrim = scrimRef.current
    if (!panel) return
    const from = panel.getBoundingClientRect().height || 320
    offscreenRef.current = false
    const value = springValue(1, (p) => {
      offsetRef.current = Math.max(0, p * from)
      panel.style.transform = p <= 0.0005 ? '' : `translate3d(0, ${(p * from).toFixed(2)}px, 0)`
      if (scrim) scrim.style.opacity = String(1 - Math.min(1, Math.max(0, p)))
    })
    value.onUpdate(1)
    openSpring.current = value
    animateSpring(value, 0, SPRING.sheetOpen)
    return () => {
      stopSpring(value)
      openSpring.current = null
      // Closing: the close spring takes over from where the panel is.
      if (!openRef.current) return
      panel.style.transform = ''
      if (scrim) scrim.style.opacity = ''
    }
  }, [open])

  // Every close the app triggers (Save, Cancel, Done, a row, the scrim,
  // Escape) slides the panel down with sheetClose and fades the scrim with it
  // (UX lead, 2026-12-13). The page takes taps at once; a focused field blurs
  // so the keyboard goes down with the sheet; it unmounts within 2 px of off
  // screen. Reduce Motion, and the floating desktop dialog: a 200 ms fade.
  useLayoutEffect(() => {
    if (open || !present) return
    const panel = panelRef.current
    const scrim = scrimRef.current
    const frame = panel?.parentElement
    if (!panel || offscreenRef.current) { offscreenRef.current = false; setPresent(false); return }
    const focused = document.activeElement
    if (focused instanceof HTMLElement && panel.contains(focused)) focused.blur()
    if (frame) frame.style.pointerEvents = 'none'
    if (frame && !floating) {
      const layout = openLayoutRef.current ?? {
        screen: Math.max(window.innerHeight, kbScreenRef.current),
        lift: parseFloat(getComputedStyle(frame).paddingBottom) || 0,
        panelPad: parseFloat(getComputedStyle(panel).paddingBottom) || 0,
        height: panel.getBoundingClientRect().height,
        vh: panel.style.getPropertyValue('--sheet-vh'),
      }
      const { screen, lift, panelPad, height } = layout
      closeLayoutRef.current = layout
      Object.assign(frame.style, { top: '0px', bottom: 'auto', height: `${screen}px`, paddingBottom: '0px' })
      // The panel keeps its exact size until it unmounts: at close start the
      // owner can drop or shorten its content (Save → "Saving…", the editor
      // closing) and the viewport grows back as the keyboard leaves. On an
      // iPhone 16 the panel reflowed for one frame and the page showed where
      // its bottom had been (UX review, 2026-12-14). It only translates now.
      Object.assign(panel.style, { height: `${height + lift}px`, minHeight: `${height + lift}px`, maxHeight: `${height + lift}px`, overflow: 'hidden' })
      if (lift > 0) panel.style.paddingBottom = `${panelPad + lift}px`
    }
    let done = false
    const finish = () => { if (done) return; done = true; setPresent(false) }
    const reset = () => {
      panel.style.transition = ''
      panel.style.opacity = ''
      if (scrim) { scrim.style.transition = ''; scrim.style.opacity = '' }
      if (frame) frame.style.pointerEvents = ''
      // Opened again mid-close: the open layout sizes the panel again.
      Object.assign(panel.style, { height: '', minHeight: '', overflow: '' })
      closeLayoutRef.current = null
    }
    if (floating || prefersReducedMotion()) {
      panel.style.transition = 'opacity 200ms ease'
      panel.style.opacity = '0'
      if (scrim) { scrim.style.transition = 'opacity 200ms ease'; scrim.style.opacity = '0' }
      const id = window.setTimeout(finish, 200)
      return () => { window.clearTimeout(id); if (!done) reset() }
    }
    // Off the bottom of the screen, keyboard lift included.
    const rect = panel.getBoundingClientRect()
    const screenBottom = Math.max(window.innerHeight, kbScreenRef.current)
    // Gone once its top (and shadow) is below the screen. The spring aims
    // past that point: a critically damped spring crawls its last pixels,
    // and the sheet's top edge hung over the tab bar for ~0.3 s.
    const gone = offsetRef.current + Math.max(rect.height, screenBottom - rect.top) + SHEET_SHADOW_PX
    const target = gone + SHEET_OVERSHOOT_PX
    const startScrim = scrim ? Number(scrim.style.opacity || 1) : 1
    // On the compositor, like the copy: on the iPhone the main-thread slide
    // let the page show through for 1–2 frames as the keyboard went down,
    // and the copy (already animated this way) never did (UX review,
    // 2026-12-14).
    if (typeof panel.animate === 'function') {
      const from = offsetRef.current
      const { duration } = springToward(SPRING.sheetClose, from, gone, target)
      const timing: KeyframeAnimationOptions = { duration, easing: SHEET_CLOSE_EASING, fill: 'forwards' }
      const slide = panel.animate([{ transform: `translate3d(0, ${from}px, 0)` }, { transform: `translate3d(0, ${gone}px, 0)` }], timing)
      const fade = scrim?.animate([{ opacity: startScrim * (1 - from / gone) }, { opacity: 0 }], timing)
      // Its clock starts at the first paint (not now, as the copy's does):
      // after Save the owner's re-render can hold the main thread for 0.3 s,
      // and a clock started now had already run out by the first frame.
      slide.onfinish = finish
      return () => {
        if (done) return
        // Opened again mid-close: hand the current position to the open spring.
        const y = new DOMMatrixReadOnly(getComputedStyle(panel).transform).m42
        offsetRef.current = Number.isFinite(y) ? y : from
        panel.style.transform = `translate3d(0, ${offsetRef.current}px, 0)`
        if (scrim) scrim.style.opacity = getComputedStyle(scrim).opacity
        slide.cancel()
        fade?.cancel()
        reset()
      }
    }
    const value = springValue(offsetRef.current, (y) => {
      offsetRef.current = y
      panel.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`
      if (scrim) scrim.style.opacity = String(Math.max(0, startScrim * (1 - y / gone)))
      if (y >= gone - 2) finish()
    })
    animateSpring(value, target, { ...SPRING.sheetClose, onDone: finish })
    return () => {
      stopSpring(value)
      if (done) return
      // Opened again mid-close: the open spring rises from here.
      reset()
    }
  }, [open, present, floating])

  // A sheet whose owner unmounts it outright (it renders only while open)
  // can't stay mounted: a static copy of the panel and scrim slides down in
  // its place, so those sheets close the same way.
  const presentRef = useRef(present)
  presentRef.current = present
  useLayoutEffect(() => () => {
    const panel = panelRef.current
    if (!presentRef.current || !panel || offscreenRef.current || typeof document === 'undefined') return
    slideOutGhost(panel, scrimRef.current, { offset: offsetRef.current, screen: Math.max(window.innerHeight, kbScreenRef.current), fade: floatingRef.current || prefersReducedMotion() })
  }, [])

  // Drag down to close (phones). The grabber has always promised it; before
  // 2026-12 no sheet answered the swipe. lib/sheetDrag.ts has the rules.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    if (!open || floating) return
    const panel = panelRef.current
    if (!panel) return
    const scrim = scrimRef.current
    let start: { x: number; y: number; scroller: Element | null } | null = null
    let dragging: boolean | null = null
    let dy = 0
    let last = { y: 0, t: 0 }
    let samples: Array<{ y: number; t: number }> = []
    let velocity = 0
    let height = 0
    let settle: SpringValue | null = null
    const paint = (y: number) => {
      offsetRef.current = Math.max(0, y)
      panel.style.transform = y > 0.5 ? `translate3d(0, ${y.toFixed(2)}px, 0)` : ''
      if (scrim) scrim.style.opacity = String(1 - Math.min(1, Math.max(0, y / (height || 1))))
    }
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]
      if (e.touches.length !== 1 || !t) { start = null; return }
      if (e.target instanceof Element && e.target.closest('[data-no-sheet-drag], input[type="range"]')) { start = null; return }
      start = { x: t.clientX, y: t.clientY, scroller: scrollerWithin(e.target instanceof Element ? e.target : null, panel) }
      dragging = null
      dy = 0
      velocity = 0
      last = { y: t.clientY, t: performance.now() }
      samples = [last]
    }
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!start || !t) return
      const mx = t.clientX - start.x
      const my = t.clientY - start.y
      if (dragging === null) {
        if (Math.abs(mx) < SHEET_DRAG_SLOP && Math.abs(my) < SHEET_DRAG_SLOP) return
        dragging = startsSheetDrag(mx, my, start.scroller ? start.scroller.scrollTop : null)
        if (!dragging) { start = null; return }
        height = panel.getBoundingClientRect().height
        // iOS sheets drop the keyboard as the drag begins, so the sheet never
        // slides under it (design spec 2026-12-13, about-sheet).
        const focused = document.activeElement
        if (focused instanceof HTMLElement && panel.contains(focused)) focused.blur()
        if (openSpring.current) stopSpring(openSpring.current)
        if (settle) { stopSpring(settle); settle = null }
        // Fold the slop in so the sheet starts under the finger, not 8 px behind it.
        start.y = t.clientY - Math.max(0, my - SHEET_DRAG_SLOP)
      }
      e.preventDefault()
      last = { y: t.clientY, t: performance.now() }
      // Speed over the last ~100 ms, not the last frame: a thumb flick slows
      // in its final frame, and that alone read as too slow to close
      // (founder's iPhone, 2026-12-13: a 70 px flick stayed open 2 runs in 3).
      samples.push(last)
      while (samples.length > 2 && last.t - samples[1].t >= SHEET_VELOCITY_WINDOW_MS) samples.shift()
      velocity = sheetDragVelocity(samples)
      dy = Math.max(0, t.clientY - start.y)
      if (!prefersReducedMotion()) paint(dy)
    }
    const onEnd = () => {
      const was = dragging
      start = null
      dragging = null
      if (!was) return
      // A finger that stopped before lifting has no speed left.
      if (performance.now() - last.t > 80) velocity = 0
      const close = sheetDragCloses(dy, height, velocity)
      // The page under a closing sheet takes taps at once.
      if (close && panel.parentElement) panel.parentElement.style.pointerEvents = 'none'
      if (prefersReducedMotion()) { if (close) { offscreenRef.current = true; onCloseRef.current() } return }
      if (close) {
        // Close as soon as the sheet is out of sight: a critically damped
        // spring crawls its last pixels for ~1 s, and an invisible sheet
        // there would swallow the next tap (design review of PR 835).
        let done = false
        const finish = () => {
          if (done) return
          done = true
          if (settle) { stopSpring(settle); settle = null }
          offscreenRef.current = true
          onCloseRef.current()
          // A sheet whose owner kept it open comes back instead of staying off screen.
          requestAnimationFrame(() => {
            if (!panel.isConnected || !openRef.current) return
            offscreenRef.current = false
            paint(0)
            if (panel.parentElement) panel.parentElement.style.pointerEvents = ''
          })
        }
        const value = springValue(dy, (y) => { paint(y); if (y >= height - 2) finish() })
        settle = value
        animateSpring(value, height, { ...SPRING.sheetClose, v: Math.max(0, velocity), onDone: finish })
      } else {
        const value = springValue(dy, paint)
        settle = value
        animateSpring(value, 0, { ...SPRING.sheetOpen, v: velocity, onDone: () => paint(0) })
      }
    }
    panel.addEventListener('touchstart', onStart, { passive: true })
    panel.addEventListener('touchmove', onMove, { passive: false })
    panel.addEventListener('touchend', onEnd)
    panel.addEventListener('touchcancel', onEnd)
    return () => {
      if (settle) stopSpring(settle)
      panel.removeEventListener('touchstart', onStart)
      panel.removeEventListener('touchmove', onMove)
      panel.removeEventListener('touchend', onEnd)
      panel.removeEventListener('touchcancel', onEnd)
    }
  }, [open, floating])

  if (!present || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-end justify-center sm:items-center"
      role="presentation"
      style={frozen ? { top: 0, bottom: 'auto', height: frozen.screen, paddingBottom: 0 } : sheetFrame}
      data-keyboard-inset={(kb.keyboard || kb.inset) || undefined}
      // A closing sheet is gone for assistive tech and taps at once; only its
      // picture slides away.
      aria-hidden={open ? undefined : true}
      inert={open ? undefined : true}
      data-closing={open ? undefined : ''}
    >
      <div ref={scrimRef} className="absolute inset-0 bg-black/40" onClick={open ? onClose : undefined} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        // With the keyboard up: fit what's visible and drop the home-indicator padding.
        style={frozen
          ? { height: frozen.height + frozen.lift, minHeight: frozen.height + frozen.lift, maxHeight: frozen.height + frozen.lift, overflow: 'hidden', ...(frozen.lift > 0 ? { paddingBottom: frozen.panelPad + frozen.lift } : {}), ...(frozen.vh ? { ['--sheet-vh' as string]: frozen.vh } : {}) }
          : kb.keyboard
          ? { maxHeight: `calc(${kb.settled}px - env(safe-area-inset-top) - 12px)`, paddingBottom: 8, ['--sheet-vh' as string]: `${kb.settled / 100}px` }
          : kb.inset ? { maxHeight: `calc(${kb.visible}px - env(safe-area-inset-top) - 12px)`, paddingBottom: 8 } : undefined}
        className={cn(
          'relative flex max-h-[88dvh] w-full flex-col rounded-t-sheet bg-white pb-[max(env(safe-area-inset-bottom),0.5rem)] shadow-[0_-8px_30px_rgba(0,0,0,0.12)] focus:outline-none sm:max-w-md sm:rounded-sheet sm:pb-2',
          className,
        )}
      >
        <div className="flex justify-center pb-1 pt-2" aria-hidden="true">
          {/* No grabber on desktop dialogs (design audit B5). */}
          <span className="h-[5px] w-9 rounded-full bg-ink-4 lg:hidden" />
        </div>
        <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto"><InSheetContext.Provider value>{open ? children : lastChildren.current}</InSheetContext.Provider></div>
        {(open ? footer : lastFooter.current) ? <div className="relative shrink-0 px-5 pb-1 pt-3 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-[20px] before:bg-gradient-to-t before:from-white before:to-white/0 before:content-['']" data-sheet-footer="">{open ? footer : lastFooter.current}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
