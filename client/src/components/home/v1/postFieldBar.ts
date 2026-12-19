import { create } from 'zustand'
import { useEffect, type RefObject } from 'react'
import { holdBars } from '@/hooks/useHideOnScroll'

/**
 * Home on phones (founder 2026-12-19): the post field sticks under the header
 * and slides away and back with it, as one block. It is the same element as
 * the one at the top of the page, so there is never a second field and
 * reaching the top has nothing to swap.
 */

/** What the stuck field adds under the header: 4 above, the 44 field, 8 below and the hairline. */
export const POST_FIELD_BAR = 57

interface PostFieldBar {
  /** The page has carried the field up to the header: from here on it sticks. */
  stuck: boolean
  /** Stuck and on screen: anything floating under the header makes room for it. */
  showing: boolean
}

export const usePostFieldBar = create<PostFieldBar>(() => ({ stuck: false, showing: false }))

/** Where the field's box sticks: its own 8 pt top padding sits half under the header, which leaves 4. */
const STICK_OVERLAP = 4

/**
 * Watches `mark`, an empty element at the field's own place in the page.
 * Header and field stay until that place has left the screen: sliding away
 * sooner would leave a blank strip where the field was.
 */
export function useStuckPostField(mark: RefObject<HTMLElement | null>, field: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const header = parseFloat(document.documentElement.style.getPropertyValue('--app-header-height')) || 0
      const stuck = !!mark.current && header > 0 && mark.current.getBoundingClientRect().top < header - STICK_OVERLAP
      if (stuck !== usePostFieldBar.getState().stuck) usePostFieldBar.setState({ stuck })
    }
    const onMove = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    const release = holdBars(() => !!mark.current && mark.current.getBoundingClientRect().top + (field.current?.offsetHeight ?? 0) > 0)
    window.addEventListener('scroll', onMove, { passive: true })
    window.addEventListener('resize', onMove)
    return () => {
      release()
      window.removeEventListener('scroll', onMove)
      window.removeEventListener('resize', onMove)
      cancelAnimationFrame(frame)
      usePostFieldBar.setState({ stuck: false, showing: false })
    }
  }, [mark, field])
}
