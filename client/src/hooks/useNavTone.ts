import { useEffect, useState } from 'react'

export type NavTone = 'dark' | 'light'

/** Where the bar's middle sits, in px from the top of the screen. */
const BAR_LINE = 44

/**
 * What the top bar floats over: sections marked `data-nav-tone="light"` are
 * white, everything else on the public home page is dark.
 */
export function useNavTone(): NavTone {
  const [tone, setTone] = useState<NavTone>('dark')
  useEffect(() => {
    const read = () => {
      const light = [...document.querySelectorAll('[data-nav-tone="light"]')].some((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return top <= BAR_LINE && bottom > BAR_LINE
      })
      setTone(light ? 'light' : 'dark')
    }
    read()
    window.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => {
      window.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
    }
  }, [])
  return tone
}
