import { useCallback, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { splitTypedText, stateWithTypedText } from '@/lib/typedText'
import { paramsWithTypedText } from '@/lib/typedTextParams'

type Init = URLSearchParams | Record<string, string>

/**
 * `useSearchParams` for screens with a search box: the typed text reads and
 * writes like any other parameter (`get('q')`, `set('q', …)`), and is kept in
 * the history entry's state instead of the address (lib/typedText).
 *
 * The setter is stable: it does not change when the parameters do.
 */
export function useSearchParamsWithTypedText(): [URLSearchParams, (next: Init, options?: { replace?: boolean }) => void] {
  const location = useLocation()
  const navigate = useNavigate()

  const params = useMemo(() => paramsWithTypedText(location.search, location.state), [location.search, location.state])

  // The rest of the entry's state (where the member came from, …) is carried
  // over on every write; read through a ref so the setter stays stable.
  const state = useRef(location.state)
  state.current = location.state

  const setParams = useCallback((next: Init, options?: { replace?: boolean }) => {
    const { search, typed } = splitTypedText(new URLSearchParams(next).toString())
    navigate({ search }, { replace: options?.replace, state: stateWithTypedText(state.current, typed) })
  }, [navigate])

  return [params, setParams]
}
