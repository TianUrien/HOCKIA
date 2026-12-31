import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

const FADE = 'duration-[250ms] ease-[cubic-bezier(.2,0,0,1)] motion-reduce:transition-none'

/**
 * A screen with a cover: its buttons are glass over the cover, held in place,
 * and a white bar takes over when `line` reaches them, so nothing passes under
 * the buttons. The same line hands back on the way up.
 *
 * `line`: where that line is now, in the window; null while it is not drawn.
 * It starts to count on the first scroll: "at rest" is the cover's place in the
 * page, not in the window, because a screen can open already scrolled (Back).
 *
 * The change cross-fades only when the member scrolls. Until their first own
 * touch, wheel or key it comes from the first measure or from Back returning to
 * the place being read: a jump, so it happens at once. Cross-fading it showed
 * both titles over each other (iPhone check of 1.3.30, fault 30).
 */
export function useCoverBar(cover: RefObject<HTMLElement | null>, controls: RefObject<HTMLElement | null>, line: () => number | null) {
  const restTop = useRef<number | null>(null)
  const lineRef = useRef(line)
  lineRef.current = line
  const [barOn, setBarOn] = useState(false)
  const [barFades, setBarFades] = useState(false)
  useEffect(() => {
    const opts = { passive: true, capture: true } as const
    const events = ['touchstart', 'wheel', 'keydown'] as const
    const on = () => { setBarFades(true); off() }
    const off = () => events.forEach((e) => document.removeEventListener(e, on, { capture: true }))
    events.forEach((e) => document.addEventListener(e, on, opts))
    return off
  }, [])
  useLayoutEffect(() => {
    const update = () => {
      const at = lineRef.current()
      if (!cover.current || !controls.current || at === null) return
      const top = cover.current.getBoundingClientRect().top
      if (restTop.current === null) restTop.current = top + window.scrollY
      setBarOn(top < restTop.current - 1 && at <= controls.current.getBoundingClientRect().bottom)
    }
    update()
    // Captured: an inner box's scroll event does not bubble to the document.
    document.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)
    return () => { document.removeEventListener('scroll', update, { capture: true }); window.removeEventListener('resize', update) }
  }, [cover, controls])
  return {
    barOn,
    barFades,
    barFade: barFades ? `transition-[opacity,transform] ${FADE}` : '',
    controlsFade: barFades ? `transition-opacity ${FADE}` : '',
  }
}
