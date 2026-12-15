/**
 * iOS edge swipe back (UX lead + founder, 2026-12-12: "only on detail screens").
 *
 * Capacitor's WKWebView leaves the native back gesture off, and turning it on
 * would walk raw WebView history (back into sign-in, onboarding or the Terms
 * gate), work on the root tabs and ignore open sheets. This is the web
 * version, scoped: a drag that starts within 20 pt of the left edge, on a
 * detail screen only, following the Android Back order (lib/nativeBack.ts):
 * an open overlay closes first, then the screen goes back.
 */
import { isRootPath } from '@/lib/navDrawer'

/** Width of the edge zone a swipe must start in, in CSS px (= pt). */
export const EDGE_ZONE = 20

/** Screens that never go back by swipe: entry, sign-in, onboarding, gates. */
const NEVER = [
  /^\/$/,
  /^\/signin/, /^\/signup/, /^\/auth\//, /^\/verify-email/, /^\/forgot-password/, /^\/reset-password/,
  /^\/complete-profile/, /\/onboarding(\/|$)/, /^\/juniors-waitlist/, /^\/terms/, /^\/privacy-policy/,
  /^\/oauth\//, /^\/offline/, /^\/email-action/, /^\/invite\//,
]

/** Whether a swipe from the edge may go back from this path. */
export function edgeBackAllowed(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, '') || '/'
  if (isRootPath(p) || p === '/messages') return false
  return !NEVER.some((re) => re.test(p))
}

/** A drag commits past 35 % of the width, or on a flick (> 0.5 px/ms over more than 24 px). */
export function edgeBackCommits(dx: number, ms: number, width: number): boolean {
  if (dx <= 0) return false
  return dx > width * 0.35 || (dx > 24 && dx / Math.max(ms, 1) > 0.5)
}

/**
 * The detail screen's own back action (DetailNavBar registers it while
 * mounted), so the swipe uses the same fallback path or custom onBack as
 * the chevron. The latest registration wins.
 */
const detailBacks: Array<() => void> = []

export function registerDetailBack(back: () => void): () => void {
  detailBacks.push(back)
  return () => {
    const i = detailBacks.lastIndexOf(back)
    if (i >= 0) detailBacks.splice(i, 1)
  }
}

export function currentDetailBack(): (() => void) | null {
  return detailBacks.length ? detailBacks[detailBacks.length - 1] : null
}

/**
 * A PushStack takes the edge swipe over while it has a pushed screen: it moves
 * only the top layer, so the real screen underneath shows (not a blank page).
 * `move` gets the finger's offset in px; `end` says whether the swipe commits
 * and how fast the finger was moving right at release (px/s).
 * `prepare` runs when a finger lands in the edge zone, before we know it is a
 * swipe, so the work of showing the screen underneath is done by the first
 * moving frame; `release` undoes it when no swipe followed.
 */
export interface EdgeDrag {
  prepare: () => void
  release: () => void
  begin: () => void
  move: (dx: number) => void
  end: (commit: boolean, velocity: number) => void
}
let edgeDrag: EdgeDrag | null = null

export function registerEdgeDrag(drag: EdgeDrag): () => void {
  edgeDrag = drag
  return () => { if (edgeDrag === drag) edgeDrag = null }
}

export function currentEdgeDrag(): EdgeDrag | null {
  return edgeDrag
}
