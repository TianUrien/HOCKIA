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
export function edgeBackAllowed(pathname: string, search = ''): boolean {
  const p = pathname.replace(/\/+$/, '') || '/'
  // The list has no back; a chat opened from a camp, a profile… lives on the
  // same path and says so in the query (fault 89).
  if (p === '/messages') {
    const query = new URLSearchParams(search)
    return Boolean(query.get('conversation') || query.get('new'))
  }
  if (isRootPath(p)) return false
  return !isEntryPath(p)
}

/** Entry, sign-in, onboarding and the gates. */
export function isEntryPath(pathname: string): boolean {
  return NEVER.some((re) => re.test(pathname))
}

/** A drag commits past 35 % of the width, or on a flick (> 0.5 px/ms over more than 24 px). */
export function edgeBackCommits(dx: number, ms: number, width: number): boolean {
  if (dx <= 0) return false
  return dx > width * 0.35 || (dx > 24 && dx / Math.max(ms, 1) > 0.5)
}

/**
 * Where a back action lands: a number of entries back, the path of the screen
 * it names (the nearest entry showing it), or null when only the screen knows.
 */
export type BackTarget = number | string | null

/** Entries back (negative) to the target, given the path of each entry behind. */
export function resolveBack(target: BackTarget, index: number, behind: ReadonlyMap<number, string>): number | null {
  if (target === null) return null
  if (typeof target === 'number') return behind.has(index + target) ? target : null
  const whole = target.includes('?')
  for (let i = index - 1; i >= 0; i--) {
    const path = behind.get(i)
    if (path !== undefined && (whole ? path : path.split('?')[0]) === target) return i - index
  }
  return null
}

/**
 * The detail screen's own back action (DetailNavBar registers it while
 * mounted), so the swipe uses the same fallback path or custom onBack as
 * the chevron. The latest registration wins.
 */
export interface DetailBack { back: () => void; target: () => BackTarget }
const detailBacks: DetailBack[] = []

export function registerDetailBack(back: () => void, target: () => BackTarget = () => null): () => void {
  const entry = { back, target }
  detailBacks.push(entry)
  return () => {
    const i = detailBacks.lastIndexOf(entry)
    if (i >= 0) detailBacks.splice(i, 1)
  }
}

export function currentDetailBack(): DetailBack | null {
  return detailBacks.length ? detailBacks[detailBacks.length - 1] : null
}

/**
 * The swipe keeps still copies of the screens behind (lib/screenStills.ts,
 * iPhone app only). What takes someone or something off a list, or changes what
 * it is, turns them into placeholders: block, report, a deleted or edited post,
 * a changed opportunity, a decision on an applicant. A like, a comment, a shortlist, a
 * connection or a sent application do not: only a label differs, for half a
 * second (UX lead 2026-12-19).
 */
let dropper: (() => void) | null = null
export function setStillsDropper(fn: (() => void) | null): void { dropper = fn }
export function dropScreenStills(): void { dropper?.() }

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
