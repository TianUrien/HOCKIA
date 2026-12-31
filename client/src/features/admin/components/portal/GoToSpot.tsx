/**
 * Takes the person to the card they chose in the search or in "Dónde está
 * cada cosa". Goes under the page's title. Waits for the page's data, scrolls
 * once and moves the focus to the card's title. If the card is not there
 * because it is empty, it says so in one line.
 */
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { askedSpot } from '../../lib/portalMap'

/** The top bar (64) and some air. */
const TOP = 80
/** How long something above the card may still arrive. */
const SETTLES = 5000

export function GoToSpot({ read }: { read: 'loading' | 'failed' | 'ready' }) {
  const { key, state } = useLocation()
  // Going back or reloading is not choosing it again.
  const back = useNavigationType() === 'POP'
  const spot = back ? null : askedSpot(state)
  const id = spot?.id
  const [missing, setMissing] = useState<string | null>(null)
  const line = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (!id || read === 'loading') return
    let stop = () => {}
    // After the pages that open themselves at the top.
    const frame = requestAnimationFrame(() => {
      const card = read === 'ready' ? document.querySelector<HTMLElement>(`[data-portal-spot="${id}"]`) : null
      if (card) { stop = goTo(card); return }
      window.scrollTo({ top: 0, behavior: 'instant' })
      if (read === 'ready') setMissing(key)
    })
    return () => { cancelAnimationFrame(frame); stop() }
  }, [id, key, read])

  const empty = spot != null && read === 'ready' && missing === key
  useEffect(() => { if (empty) line.current?.focus({ preventScroll: true }) }, [empty, key])

  return empty ? <p ref={line} tabIndex={-1} style={{ outline: 'none' }} className="-mt-2 mb-6 text-[16.5px] text-[#5B5B66]">{spot.name}: no hay nada ahora.</p> : null
}

function goTo(card: HTMLElement): () => void {
  const top = () => card.getBoundingClientRect().top
  const place = () => window.scrollTo({ top: Math.max(0, window.scrollY + top() - TOP), behavior: 'instant' })
  place()
  const title = card.querySelector<HTMLElement>('h2, h3') ?? card
  title.tabIndex = -1
  title.style.outline = 'none'
  title.focus({ preventScroll: true })

  // Something above can still arrive and push the card down: put it back once,
  // unless the person has already moved.
  if (typeof ResizeObserver === 'undefined') return () => {}
  const placed = top()
  let settle: number | undefined
  const watcher = new ResizeObserver(() => {
    window.clearTimeout(settle)
    settle = window.setTimeout(() => { if (Math.abs(top() - placed) > 4) { place(); stop() } }, 150)
  })
  const moved = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
  const stop = () => {
    watcher.disconnect()
    window.clearTimeout(settle)
    window.clearTimeout(limit)
    moved.forEach((name) => window.removeEventListener(name, stop))
  }
  const limit = window.setTimeout(stop, SETTLES)
  moved.forEach((name) => window.addEventListener(name, stop, { passive: true }))
  watcher.observe(document.body)
  return stop
}
