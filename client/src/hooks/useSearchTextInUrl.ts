import { useEffect, useRef } from 'react'
import { useSearchParamsWithTypedText } from '@/hooks/useSearchParamsWithTypedText'
import { liveParamsWithTypedText } from '@/lib/typedTextParams'

/** How many of our own writes to remember while their echoes are still on the way. */
const MAX_PENDING = 50

/**
 * Keeps a search box and the history entry's typed text in step, both ways.
 * The text lives in the entry's state, never in the address (lib/typedText);
 * here it reads and writes as the `q` parameter.
 *
 * Typing writes the text to the entry; a change made elsewhere (back,
 * forward, a link) is read into the box.
 *
 * The address we write comes back to us a moment later as new search params.
 * That echo is not somebody else's navigation. When two writes are still on
 * the way (fast typing, or a keyboard that inserts a whole suggestion), the
 * echo of the first one is older than the box: taking it for a navigation put
 * the old text back, which wrote the old address, whose echo... and the two
 * values swapped until React stopped the screen (Sentry JAVASCRIPT-REACT-FV).
 * So every write is remembered until its echo arrives, and echoes are ignored.
 */
export function useSearchTextInUrl(searchQuery: string, setSearchQuery: (value: string) => void): void {
  const [searchParams, setSearchParams] = useSearchParamsWithTypedText()
  const ownWrites = useRef<string[]>([])
  // The router hands out a new setter whenever the params change. Kept in a
  // ref so the write below runs when the box changes and never because the
  // address did: on a navigation made elsewhere it would write the box's old
  // text over the new address before the box had read it.
  const setParams = useRef(setSearchParams)
  useEffect(() => { setParams.current = setSearchParams })

  // Box → address. The live address is read here, not the captured params:
  // on mount the two already agree, so this is a no-op (StrictMode safe).
  useEffect(() => {
    const trimmed = searchQuery.trim()
    const liveParams = liveParamsWithTypedText()
    const current = liveParams.get('q') ?? ''
    if (trimmed === current) return
    if (trimmed) liveParams.set('q', trimmed)
    else liveParams.delete('q')
    ownWrites.current = [...ownWrites.current, trimmed].slice(-MAX_PENDING)
    setParams.current(liveParams, { replace: true })
  }, [searchQuery])

  // Address → box. Deps are only the params: this must not run because the
  // box changed.
  useEffect(() => {
    const urlQ = searchParams.get('q') ?? ''
    const echoOf = ownWrites.current.indexOf(urlQ)
    if (echoOf !== -1) {
      // Our own write coming back; anything written before it is older still.
      ownWrites.current = ownWrites.current.slice(echoOf + 1)
      return
    }
    ownWrites.current = []
    if (urlQ !== searchQuery) setSearchQuery(urlQ)
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps
}
