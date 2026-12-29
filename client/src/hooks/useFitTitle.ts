import { useLayoutEffect, type RefObject } from 'react'

/** Below this the title truncates. 18 keeps "Oportunidades" whole at 360 wide with large text and two buttons (2026-12-29). */
const MIN_TITLE_PX = 18

/**
 * A root page's title too long for the space between its buttons shrinks to
 * fit, never cut. The title sits two levels inside its bar.
 */
export function useFitTitle(ref: RefObject<HTMLElement | null>, title: string, enabled = true): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (!enabled) return
    const bar = el?.parentElement?.parentElement
    if (!el || !bar) return
    // Sub-pixel: scrollWidth rounds, and half a pixel is enough to cut the last letter.
    const cut = () => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const text = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect().width : 0
      return el.scrollWidth > el.clientWidth || text > el.getBoundingClientRect().width + 0.1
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
    observer?.observe(bar)
    return () => { live = false; observer?.disconnect() }
  }, [ref, title, enabled])
}
