import { useEffect, useRef } from 'react'
import { registerBackGuard } from '@/lib/nativeBack'

/**
 * While `active`, Android's Back and the iOS edge swipe run `back` (what the
 * screen's own arrow does) instead of leaving the page. For forms whose steps
 * share one URL: without it, Back on step 2 left the whole form.
 */
export function useBackGuard(active: boolean, back: () => void): void {
  const latest = useRef(back)
  latest.current = back
  useEffect(() => {
    if (!active) return
    return registerBackGuard({ back: () => latest.current(), holdsSwipe: () => true })
  }, [active])
}
