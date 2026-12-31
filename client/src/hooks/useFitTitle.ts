import { useLayoutEffect, useState } from 'react'

/** Below this a root title would read as a section title; then it truncates. */
const MIN_TITLE_PX = 24

/**
 * A root page's title too long for the space between its buttons shrinks to
 * fit, never cut. The title sits two levels inside its bar. Returns the
 * title's ref: a page can draw it after its first render, and it is fitted then.
 */
export function useFitTitle(title: string, enabled = true): (el: HTMLElement | null) => void {
  const [el, setEl] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!enabled) return
    const bar = el?.parentElement?.parentElement
    if (!el || !bar) return
    // Sub-pixel: scrollWidth rounds, and 0.06 px was enough to cut "Comunidad"
    // (2026-12-29). 0.02 is one step of the browser's own layout rounding.
    const cut = () => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const text = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect().width : 0
      return el.scrollWidth > el.clientWidth || text > el.getBoundingClientRect().width + 0.02
    }
    const fit = () => {
      el.style.fontSize = ''
      let size = parseFloat(getComputedStyle(el).fontSize)
      while (size > MIN_TITLE_PX && cut()) el.style.fontSize = `${--size}px`
    }
    fit()
    let live = true
    // The display font can arrive after the first paint and is wider.
    void document.fonts?.ready.then(() => { if (live) fit() })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    const watch = () => { observer?.observe(bar); for (const part of bar.children) observer?.observe(part) }
    watch()
    // The photo, the bell or a button can arrive after the first fit, and the
    // bar keeps its width: look again when a piece beside the title comes or goes.
    const pieces = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { watch(); fit() })
    pieces?.observe(bar, { childList: true, subtree: true })
    return () => { live = false; observer?.disconnect(); pieces?.disconnect() }
  }, [el, title, enabled])
  return setEl
}
