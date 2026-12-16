import { useLayoutEffect } from 'react'

/**
 * Locks the document scroll so that only in-app scroll containers can move.
 * Essential for immersive surfaces like chat where the browser viewport
 * should remain visually stable during keyboard animations.
 *
 * REENTRANT: multiple components can hold a lock at once (e.g. an opportunity
 * detail modal with a nested "Apply" modal on top). Only the FIRST lock
 * captures the scroll position and pins the body; nested locks just bump a
 * counter. The body is restored — and the scroll position re-applied — only
 * when the LAST lock releases. Without this, a nested lock mounting while the
 * body is already `position: fixed` would read `window.scrollY` as 0 and,
 * on release, scroll the page to the top (a visible jump).
 */

let lockCount = 0
let savedScrollY = 0
let savedStyles: {
  htmlOverflow: string
  bodyOverflow: string
  bodyPosition: string
  bodyWidth: string
  bodyTop: string
  bodyBottom: string
  bodyHeight: string
} | null = null

/**
 * How far the page is scrolled, also while a sheet or the menu holds it: the
 * window itself reads 0 then, and bars that follow the scroll would reset.
 */
export function pageScrollY(): number {
  return lockCount > 0 ? savedScrollY : window.scrollY
}

/** True while a sheet or the menu holds the page still. */
export function isPageScrollHeld(): boolean {
  return lockCount > 0
}

export function useBodyScrollLock(enabled: boolean) {
  useLayoutEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') {
      return
    }

    const root = document.documentElement
    const body = document.body

    lockCount += 1
    if (lockCount === 1) {
      // First lock — capture state + pin the body.
      savedScrollY = window.scrollY
      savedStyles = {
        htmlOverflow: root.style.overflow,
        bodyOverflow: body.style.overflow,
        bodyPosition: body.style.position,
        bodyWidth: body.style.width,
        bodyTop: body.style.top,
        bodyBottom: body.style.bottom,
        bodyHeight: body.style.height,
      }

      root.setAttribute('data-chat-scroll-lock', 'true')
      body.setAttribute('data-chat-scroll-lock', 'true')

      root.style.overflow = 'hidden'
      body.style.overflow = 'hidden'
      body.style.position = 'fixed'
      body.style.width = '100%'
      // The body becomes a box the size of the screen that holds the page at
      // the place it was scrolled to. Shifting it up instead (top: -scrollY)
      // kept the picture but carried every sticky bar off with the page, so
      // the top bar vanished under a sheet and text ran under the clock
      // (simulator, 2026-12-16). Filling the screen also keeps the body's own
      // background behind a modal's translucent backdrop, with no bare strip.
      body.style.top = '0'
      body.style.bottom = '0'
      body.style.height = 'auto'
      body.scrollTop = savedScrollY
    }

    return () => {
      lockCount -= 1
      if (lockCount <= 0) {
        lockCount = 0
        if (savedStyles) {
          root.style.overflow = savedStyles.htmlOverflow
          body.style.overflow = savedStyles.bodyOverflow
          body.style.position = savedStyles.bodyPosition
          body.style.width = savedStyles.bodyWidth
          body.style.top = savedStyles.bodyTop
          body.style.bottom = savedStyles.bodyBottom
          body.style.height = savedStyles.bodyHeight
          savedStyles = null
        }
        root.removeAttribute('data-chat-scroll-lock')
        body.removeAttribute('data-chat-scroll-lock')
        if (typeof window.scrollTo === 'function') {
          // behavior: 'instant' overrides the global `scroll-smooth` set on
          // <html> (globals.css). Without it, the cleanup's restore animates
          // over ~300ms and the user sees the page "scroll back" after closing
          // the modal. We want this single paint, invisible.
          window.scrollTo({ top: savedScrollY, left: 0, behavior: 'instant' })
        }
      }
    }
  }, [enabled])
}
