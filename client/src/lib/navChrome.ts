import { createContext, useContext, useLayoutEffect } from 'react'
import { create } from 'zustand'

/**
 * Screens that bring their own bottom bar (Profile v2 public action bar —
 * "fixed, never hides", Figma PR1) hide the tab bar while they're mounted.
 * A counter, so overlapping screens can't leave it hidden by mistake.
 *
 * Pushed screens inside a PushStack (Edit profile and its sub-screens) count
 * apart, in `leafHide`: while the stack animates a push or pop over the base
 * screen, the bar stays on screen under the moving layer and slides with the
 * base (`stackShowBar`), as a native tab bar does with hidesBottomBarWhenPushed.
 */
export type PageSurfaceTone = 'subtle' | 'muted'

interface NavChromeState {
  hideTabBar: number
  leafHide: number
  /** A PushStack is animating with the base screen underneath: keep the bar up. */
  stackShowBar: boolean
  /** A pushed (light) screen covers the status bar of the base screen's hero. */
  leafOverStatusBar: boolean
  /** The page loader (App's Suspense fallback, sign-in) is on screen. */
  pageLoading: number
  /** Grey pages on screen, newest last: the room under the page and the fade behind the bar take this colour. */
  pageSurfaces: PageSurfaceTone[]
  setPageLoading: (by: 1 | -1) => void
  push: () => void
  pop: () => void
  pushLeaf: () => void
  popLeaf: () => void
  setStackShowBar: (on: boolean) => void
  setLeafOverStatusBar: (on: boolean) => void
}

export const useNavChrome = create<NavChromeState>((set) => ({
  hideTabBar: 0,
  leafHide: 0,
  stackShowBar: false,
  leafOverStatusBar: false,
  pageLoading: 0,
  pageSurfaces: [],
  setPageLoading: (by) => set((s) => ({ pageLoading: Math.max(0, s.pageLoading + by) })),
  push: () => set((s) => ({ hideTabBar: s.hideTabBar + 1 })),
  pop: () => set((s) => ({ hideTabBar: Math.max(0, s.hideTabBar - 1) })),
  pushLeaf: () => set((s) => ({ leafHide: s.leafHide + 1 })),
  popLeaf: () => set((s) => ({ leafHide: Math.max(0, s.leafHide - 1) })),
  setStackShowBar: (on) => set({ stackShowBar: on }),
  // Called on every animation frame: notify only on a change.
  setLeafOverStatusBar: (on) => set((s) => (s.leafOverStatusBar === on ? s : { leafOverStatusBar: on })),
}))

/** Whether the tab bar is hidden by a screen right now. */
export function tabBarHidden(s: Pick<NavChromeState, 'hideTabBar' | 'leafHide' | 'stackShowBar'>): boolean {
  return s.hideTabBar > 0 || (s.leafHide > 0 && !s.stackShowBar)
}

/** True for a PushStack's base screen while a pushed screen covers it (settled). */
export const StackCoveredContext = createContext(false)

/** Set by PushStack around its pushed layers. */
export const StackLeafContext = createContext(false)

/**
 * While `active`, a tab bar that is not on screen yet waits, so it arrives
 * with the page and never over an empty one. A bar already up stays.
 */
export function useHoldTabBar(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return
    useNavChrome.getState().setPageLoading(1)
    return () => useNavChrome.getState().setPageLoading(-1)
  }, [active])
}

/**
 * Hide the tab bar while `active` (and the calling screen) is mounted.
 * A layout effect, so the bar is gone in the same frame the screen first
 * paints (a passive effect let it show over the new screen for one frame).
 */
export function useHideTabBar(active: boolean) {
  const inLeaf = useContext(StackLeafContext)
  useLayoutEffect(() => {
    if (!active) return
    const s = useNavChrome.getState()
    if (inLeaf) { s.pushLeaf(); return () => useNavChrome.getState().popLeaf() }
    s.push()
    return () => useNavChrome.getState().pop()
  }, [active, inLeaf])
}

/**
 * True while `el` sits in a PushStack layer that is covered or moving: its
 * geometry is frozen then, so scroll-spies and "at the bottom" checks must
 * not react (the window's scroll belongs to the screen on top).
 */
export function inFrozenStackLayer(el: Element | null | undefined): boolean {
  const layer = el?.closest('[data-stack-layer]') as HTMLElement | null | undefined
  return !!layer && (layer.hasAttribute('inert') || layer.style.position === 'fixed')
}

// A PushStack push or pop owns the window's scroll: it lands the screen on top
// at its own position. The app's scroll-to-top on navigation skips that one
// navigation (its effect can run after the stack has settled, which sent the
// profile back to the top after a long edge swipe; device lab 2026-12-15).
let stackNavUntil = 0
export function markStackNavigation(): void { stackNavUntil = Date.now() + 1500 }
export function takeStackNavigation(): boolean {
  const owned = Date.now() < stackNavUntil
  stackNavUntil = 0
  return owned
}

// How far a PushStack has moved its base screen: the tab bar rides with it.
// Written straight to the bar's own elements. A CSS variable on <html> did the
// same job but made WebKit restyle the whole page on every frame of a swipe
// (10 to 19 ms each on the simulator, 2026-12-15).
let stackBaseX = 0
/** The pushed screen keeps the tab bar: it stays put, over the moving screens. */
let stackBarStill = false
export function placeStackBar(el: HTMLElement | null): void {
  if (!el) return
  el.style.translate = stackBaseX && !stackBarStill ? `${stackBaseX}px 0` : ''
  el.style.zIndex = stackBarStill ? '44' : ''
}
export function setStackBaseX(px: number): void {
  stackBaseX = px
  document.querySelectorAll<HTMLElement>('[data-stack-bar]').forEach(placeStackBar)
}
export function setStackBarStill(on: boolean): void {
  stackBarStill = on
  setStackBaseX(stackBaseX)
}

/**
 * The calling screen's page is grey, not white. The tab bar keeps room under
 * every page, outside it: without this that room stayed white and showed as a
 * strip at the end of a grey page.
 */
export function usePageSurface(tone: PageSurfaceTone) {
  useLayoutEffect(() => {
    useNavChrome.setState((s) => ({ pageSurfaces: [...s.pageSurfaces, tone] }))
    return () => useNavChrome.setState((s) => {
      const at = s.pageSurfaces.lastIndexOf(tone)
      return { pageSurfaces: s.pageSurfaces.filter((_, i) => i !== at) }
    })
  }, [tone])
}
