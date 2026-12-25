import { useCallback, useEffect, useLayoutEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { hasTypedText, splitTypedText, stateWithTypedText, typedTextOfState } from '@/lib/typedText'

/**
 * Any navigation that still puts typed text in the address (an old link
 * followed inside the app, a caller that was missed) is moved to the history
 * entry's state before the browser paints. See lib/typedText.
 */
export function TypedTextOutOfAddress() {
  const location = useLocation()
  const navigate = useNavigate()
  const move = useCallback(() => {
    if (!hasTypedText(location.search)) return
    const { search, typed } = splitTypedText(location.search)
    navigate(
      { pathname: location.pathname, search, hash: location.hash },
      { replace: true, state: stateWithTypedText(location.state, { ...typedTextOfState(location.state), ...typed }) },
    )
  }, [location, navigate])
  // Before paint for a navigation made inside the app. On the very first
  // render the router is not ready to navigate yet, so the passive effect
  // repeats it; by then a moved address no longer has anything to move.
  useLayoutEffect(move, [move])
  useEffect(move, [move])
  return null
}
