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
interface NavChromeState {
  hideTabBar: number
  leafHide: number
  /** A PushStack is animating with the base screen underneath: keep the bar up. */
  stackShowBar: boolean
  push: () => void
  pop: () => void
  pushLeaf: () => void
  popLeaf: () => void
  setStackShowBar: (on: boolean) => void
}

export const useNavChrome = create<NavChromeState>((set) => ({
  hideTabBar: 0,
  leafHide: 0,
  stackShowBar: false,
  push: () => set((s) => ({ hideTabBar: s.hideTabBar + 1 })),
  pop: () => set((s) => ({ hideTabBar: Math.max(0, s.hideTabBar - 1) })),
  pushLeaf: () => set((s) => ({ leafHide: s.leafHide + 1 })),
  popLeaf: () => set((s) => ({ leafHide: Math.max(0, s.leafHide - 1) })),
  setStackShowBar: (on) => set({ stackShowBar: on }),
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
