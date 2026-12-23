/**
 * Still copies of the screens a member leaves, for the iOS edge swipe: the
 * previous screen shows under the finger without keeping it mounted (UX lead +
 * founder, 2026-12-19). A copy is the page as drawn, cloned once when the
 * router pushes the next entry, at its scroll place. It is never live.
 *
 * Loaded with IosEdgeBack, so only in the iPhone app.
 */
import { barsAreHidden } from '@/hooks/useHideOnScroll'
import { resolveBack, setStillsDropper, type BackTarget } from '@/lib/edgeBack'
import { isRootPath } from '@/lib/navDrawer'

/** Copies kept: the last few screens behind the current one. */
export const STILLS_KEPT = 4

export interface Still {
  path: string
  node: HTMLElement
  /** How far the page was scrolled. */
  top: number
  /** Scrollers inside the page that were not at their start (rails, lists). */
  scrolls: Array<{ el: Element; left: number; top: number }>
  /** The bars a scroll puts away were away. */
  barsHidden: boolean
  ground: string
  width: number
  lang: string
  /** Something in it changed since: it shows as placeholders. */
  changed?: boolean
  /** The placeholders are drawn in it already. */
  blank?: boolean
}

/** By history index. */
const stills = new Map<number, Still>()

export const historyIndex = (): number => (window.history.state as { idx?: number } | null)?.idx ?? 0
const currentPath = () => window.location.pathname + window.location.search

const LOADING = '.animate-pulse, .animate-spin, .animate-shimmer, [aria-busy="true"]'

/** Something on screen is still a skeleton or a spinner. */
export function showsLoading(root: HTMLElement): boolean {
  for (const el of root.querySelectorAll(LOADING)) if (onScreen(el)) return true
  return false
}

function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth
}

/** Photos on screen that have not arrived. */
export function waitsForPhotos(root: HTMLElement): boolean {
  for (const img of root.querySelectorAll('img')) if (!img.complete && onScreen(img)) return true
  return false
}

/** Beyond the screen by more than this, a part of the page is only its size. */
const MARGIN = 120

/** Far from the screen, with nothing that could be on it: no need to copy what is inside. */
function onlySize(el: Element, r: DOMRect): boolean {
  if (r.height < 40 || r.width < 40) return false
  const away = r.bottom < -MARGIN || r.top > window.innerHeight + MARGIN || r.right < -MARGIN || r.left > window.innerWidth + MARGIN
  return away && el.scrollHeight <= r.height + 1 && !el.querySelector('.fixed, .sticky, [style*="fixed"]')
}

/** One element and what it holds, without anything that could be taken for the page: ids, radio groups, frames. */
function copy(a: Element, scrolls: Still['scrolls']): Element {
  if (a instanceof SVGElement) return a.cloneNode(true) as Element // gradients and masks are found by id
  if (a instanceof HTMLVideoElement || a instanceof HTMLCanvasElement) return picture(a)
  const b = a.cloneNode(false) as HTMLElement
  b.removeAttribute('id')
  b.removeAttribute('name')
  if (a instanceof HTMLImageElement) {
    // Already shown: drawn with the first frame of the copy, not a beat later.
    if (a.complete && a.naturalWidth > 0 && onScreen(a)) {
      const img = b as HTMLImageElement
      img.loading = 'eager'
      img.decoding = 'sync'
      // A lazy photo or a flag is asked for again and misses that frame: draw the one on screen.
      if (!img.complete) return picture(a)
    }
    return b
  }
  // Nothing in a copy plays or loads.
  if (a instanceof HTMLIFrameElement || a instanceof HTMLAudioElement) { b.removeAttribute('src'); b.removeAttribute('autoplay'); return b }
  if (a instanceof HTMLTextAreaElement) { (b as HTMLTextAreaElement).value = a.value; return b }
  const r = a.getBoundingClientRect()
  if (onlySize(a, r)) {
    b.style.cssText += `;box-sizing:border-box;flex:none;width:${r.width}px;height:${r.height}px`
    return b
  }
  if (a.scrollLeft || a.scrollTop) scrolls.push({ el: b, left: a.scrollLeft, top: a.scrollTop })
  for (const child of a.childNodes) {
    if (child instanceof Element) { if (!child.hasAttribute('data-no-still')) b.appendChild(copy(child, scrolls)) }
    else b.appendChild(child.cloneNode())
  }
  return b
}

/** The page as it is drawn now. */
export function takeStill(root: HTMLElement): Still {
  const scrolls: Still['scrolls'] = []
  const node = copy(root, scrolls) as HTMLElement
  node.removeAttribute('style')
  return {
    path: currentPath(),
    node,
    top: Math.max(0, Math.round(-root.getBoundingClientRect().top)),
    scrolls,
    barsHidden: barsAreHidden(),
    ground: getComputedStyle(document.body).backgroundColor || '#fff',
    width: window.innerWidth,
    lang: document.documentElement.lang,
  }
}

/** What a video, a canvas or a photo is showing now, where a clone would be blank. */
function picture(el: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.className = el.className
  out.style.cssText = el.style.cssText
  if (el instanceof HTMLImageElement) {
    // No more pixels than the screen shows, in the photo's own shape, so object-fit crops it the same.
    const { offsetWidth: w, offsetHeight: h } = el
    const k = Math.min(1, Math.max(w / el.naturalWidth, h / el.naturalHeight) * window.devicePixelRatio)
    out.width = Math.max(1, Math.round(el.naturalWidth * k))
    out.height = Math.max(1, Math.round(el.naturalHeight * k))
    out.style.width = `${w}px`
    out.style.height = `${h}px`
  } else {
    out.width = el instanceof HTMLVideoElement ? el.videoWidth : el.width
    out.height = el instanceof HTMLVideoElement ? el.videoHeight : el.height
  }
  try { out.getContext('2d')?.drawImage(el, 0, 0, out.width, out.height) } catch { /* not drawable yet: stays empty */ }
  return out
}

/** The skeletons' ground (components/Skeleton). */
const BLANK = 'bg-gray-200'
/** Grounds that say nothing: the page, a card, a hairline, the fade over the tab bar. */
const PLAIN = /^bg-(white|surface|transparent|line|gradient|\[length)/

/** Part of the screen's frame: the tab bar, and on a tab its header, title and segments. */
function inFrame(el: Element | null, tab: boolean): boolean {
  if (el?.closest('nav')) return true
  return tab && !!el?.closest('header, h1, [role="tablist"]') && !el.closest('article, section')
}

/**
 * A copy of a screen that has changed since, as placeholders in the same
 * places: nothing in it can be read as true (a closed opportunity, a blocked
 * person), and the finger still moves over a screen (UX lead, 2026-12-19).
 */
function toPlaceholders(node: HTMLElement, path: string): void {
  const tab = isRootPath(path.split('?')[0])
  const hide = (text: Text, ground: string) => {
    const bar = document.createElement('span')
    bar.className = ground
    bar.style.cssText = 'color:transparent;border-radius:6px;-webkit-box-decoration-break:clone;box-decoration-break:clone'
    text.replaceWith(bar)
    bar.appendChild(text)
  }
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walk.nextNode()) texts.push(walk.currentNode as Text)
  for (const text of texts) {
    const parent = text.parentElement
    if (!text.data.trim() || !parent || parent.closest('svg')) continue
    if (!inFrame(parent, tab)) { hide(text, BLANK); continue }
    // The count beside a label ("Open 12") is the first thing to be wrong; its room stays.
    const count = parent.closest('[role="tablist"]') ? text.data.search(/\s*\(?\d/) : -1
    if (count >= 0) hide(text.splitText(count), '')
  }
  for (const el of node.querySelectorAll<HTMLElement>('*')) {
    if (inFrame(el, tab)) continue
    // Icons, and a glass pill over a photo with its outline and bars: nothing is left on a grey tile.
    if (el instanceof SVGElement || (/(^|\s)(border-white\/|ring-white\/|backdrop-blur)/.test(el.className) && !el.matches('.fixed, .sticky'))) { el.style.visibility = 'hidden'; continue }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) { el.value = ''; el.placeholder = '' }
    if (el.matches('img, canvas, video')) {
      const box = document.createElement('div')
      box.className = `${el.className} ${BLANK}`
      box.style.cssText = el.style.cssText
      for (const side of ['width', 'height'] as const) {
        const given = el instanceof HTMLImageElement && el.getAttribute(side)
        if (given && !box.style[side]) box.style[side] = `${parseFloat(given)}px`
      }
      el.replaceWith(box)
      continue
    }
    // A cover, a coloured pill or a button keeps its shape, not its colour.
    const painted = Boolean(el.style.background || el.style.backgroundColor || el.style.backgroundImage)
    const coloured = [...el.classList].filter((c) => c.startsWith('bg-') && !PLAIN.test(c))
    if (!painted && !coloured.length) continue
    el.style.background = ''
    el.classList.remove(...coloured)
    // Scrims and watermarks lie over a cover that is grey already.
    if (!el.classList.contains('pointer-events-none')) el.classList.add(BLANK)
  }
}

/** Puts a copy on a layer, at its place. The layer must be in the page. */
export function showStill(layer: HTMLElement, still: Still): void {
  if (still.changed && !still.blank) { toPlaceholders(still.node, still.path); still.blank = true }
  layer.style.background = still.ground
  // The outer layer holds the fixed bars, the inner one the page's scroll.
  const page = document.createElement('div')
  // The layer takes the touches, so none lands in the copy or under it.
  page.inert = true
  page.style.cssText = 'position:absolute;inset:0;overflow:hidden;scroll-behavior:auto;overflow-anchor:none'
  page.appendChild(still.node)
  layer.appendChild(page)
  page.scrollTop = still.top
  for (const s of still.scrolls) { s.el.scrollLeft = s.left; s.el.scrollTop = s.top }
}

/** The copy of the screen this back goes to, and how many entries behind it is. */
export function stillFor(target: BackTarget): { still: Still; steps: number } | null {
  const idx = historyIndex()
  const behind = new Map([...stills].map(([i, s]) => [i, s.path]))
  const steps = resolveBack(target, idx, behind)
  const still = steps === null ? undefined : stills.get(idx + steps)
  if (!still || steps === null) return null
  // Turned, or in another language since: it would not match.
  if (still.width !== window.innerWidth || still.lang !== document.documentElement.lang) return null
  return { still, steps }
}

export function dropStill(index: number): void { stills.delete(index) }
export function clearStills(): void { stills.clear() }
function markChanged(): void { for (const s of stills.values()) s.changed = true }

/** Copies the screen each time the router pushes the next one over it. */
export function keepStills(root: HTMLElement): () => void {
  const history = window.history
  const push = history.pushState
  const wrapped: History['pushState'] = function (this: History, ...args) {
    try {
      const idx = historyIndex()
      // Entries from here on are gone; a screen still loading has nothing to show.
      for (const i of [...stills.keys()]) if (i >= idx || i <= idx - STILLS_KEPT) stills.delete(i)
      if (!showsLoading(root)) stills.set(idx, takeStill(root))
    } catch { /* never in the way of the navigation */ }
    return push.apply(this, args)
  }
  history.pushState = wrapped
  setStillsDropper(markChanged)
  return () => {
    if (history.pushState === wrapped) history.pushState = push
    setStillsDropper(null)
    clearStills()
  }
}
