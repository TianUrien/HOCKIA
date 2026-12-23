import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Opened from inside the app, not by a link from outside or a page load. */
export const openedInApp = (): boolean => ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0

/**
 * Back inside World. The label names the screen the member came from (rows pass
 * their own title), so Back never says a league after a search. On a page
 * opened by a link there is nothing behind it: Back goes up one level.
 */
export function useWorldBack(fallbackPath: string, fallbackLabel?: string | null): { label?: string; back: () => void } {
  const navigate = useNavigate()
  const { state } = useLocation()
  const inApp = openedInApp()
  const from = (state as { fromLabel?: unknown } | null)?.fromLabel
  const back = useCallback(() => {
    if (inApp) navigate(-1)
    else navigate(fallbackPath, { replace: true })
  }, [inApp, navigate, fallbackPath])
  return { label: typeof from === 'string' && from ? from : inApp ? undefined : fallbackLabel ?? undefined, back }
}
