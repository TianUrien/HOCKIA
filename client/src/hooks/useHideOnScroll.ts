import { useEffect } from 'react'
import { create } from 'zustand'
import { pageScrollY } from '@/hooks/useBodyScrollLock'

/**
 * Home v1 motion (95:1012 §1): on phones the header slides away when the page
 * scrolls down > 8 pt and returns on any scroll up > 4 pt; always shown within
 * 48 pt of the top. Transform only, one passive listener, rAF-throttled.
 * Reduce Motion: the header stays put.
 *
 * Shared since nav v2 (decision 10): the Home header and post field, the pill
 * bar on Home, Community and Opportunities, and Community's compact bar.
 *
 * One answer for all of them (UX lead 2026-12-19): each used to follow the
 * scroll on its own, so one that mounted later could stay out of step. Bars are
 * shown on arriving at any screen, and only the member's own scroll hides them:
 * Back restoring the page's place is not a scroll.
 */
interface ScrollBars {
  hidden: boolean
  /** 0 at the top, 1 from 24 pt on. */
  edge: number
}

const useScrollBars = create<ScrollBars>(() => ({ hidden: false, edge: 0 }))

const set = (next: ScrollBars) => {
  const now = useScrollBars.getState()
  if (now.hidden !== next.hidden || now.edge !== next.edge) useScrollBars.setState(next)
}

let followers = 0
let last = 0
let anchor = 0 // where the current scroll direction started
let dir = 0
let frame = 0
/** The member has moved this screen with a finger or a wheel. */
let moved = false
let hold: (() => boolean) | null = null

const reduced = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

const onScroll = () => {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (reduced()) { set({ hidden: false, edge: 0 }); return }
    const y = Math.max(0, pageScrollY())
    let { hidden } = useScrollBars.getState()
    const d = Math.sign(y - last)
    if (d !== 0 && d !== dir) { dir = d; anchor = last }
    if (!moved) anchor = y
    if (y <= 48 || hold?.()) hidden = false
    else if (dir > 0 && y - anchor > 8) hidden = true
    else if (dir < 0 && anchor - y > 4) hidden = false
    last = y
    set({ hidden, edge: Math.min(1, y / 24) })
  })
}
const onMember = () => { moved = true }

/** A new screen: its bars are there, until the member scrolls it. */
export function showBarsOnArrival() {
  moved = false
  dir = 0
  last = anchor = pageScrollY()
  set({ ...useScrollBars.getState(), hidden: false })
}

/** Whether the member's scroll has put the bars away. */
export const barsAreHidden = () => useScrollBars.getState().hidden

/**
 * The iOS edge swipe shows the screen as it was left, bars included, so it
 * comes back with them that way (UX lead 2026-12-19). Any scroll up, or the
 * chevron, still brings them.
 */
export function keepBars(hidden: boolean) { set({ ...useScrollBars.getState(), hidden }) }

/** Keeps the bars on screen while `until` says so. Returns the release. */
export function holdBars(until: () => boolean) {
  hold = until
  return () => { if (hold === until) hold = null }
}

function follow() {
  followers += 1
  if (followers === 1) {
    showBarsOnArrival()
    set({ hidden: false, edge: 0 })
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('touchmove', onMember, { passive: true })
    window.addEventListener('wheel', onMember, { passive: true })
  }
  return () => {
    followers -= 1
    if (followers > 0) return
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('touchmove', onMember)
    window.removeEventListener('wheel', onMember)
    cancelAnimationFrame(frame)
    frame = 0
  }
}

export function useHideOnScroll(enabled: boolean) {
  useEffect(() => (enabled ? follow() : undefined), [enabled])
  const hidden = useScrollBars((s) => enabled && s.hidden)
  const edge = useScrollBars((s) => (enabled ? s.edge : 0))
  return { hidden, edge }
}
