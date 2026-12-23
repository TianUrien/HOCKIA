import { useCallback, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Router state for a sub-screen opened from the profile itself. */
export const LEAF_FROM_PROFILE = { leafFromProfile: true } as const

/**
 * Back for a profile sub-screen on the phone (Friends, References, Products…).
 * These screens open from the profile, the menu, Activity or a notification,
 * and Back returns to wherever the member was; with nothing behind (a cold
 * start from a push) it lands on the profile.
 *
 * `swipe` tells PushStack whether the profile is really the screen underneath.
 * When the member came from somewhere else, the edge swipe must not show it.
 */
export function useLeafNavigation({ open, pending = false, toProfile }: {
  /** A sub-screen is showing. */
  open: boolean
  /** The URL is about to be rewritten (an old ?tab= link), so this render says nothing yet. */
  pending?: boolean
  /** Go to the profile in place of the sub-screen. */
  toProfile: () => void
}): { back: () => void; swipe: boolean } {
  const navigate = useNavigate()
  const location = useLocation()
  const landed = useRef(false)
  if (!open && !pending) landed.current = true

  const hasHistory = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
  const fromProfile = landed.current || Boolean((location.state as { leafFromProfile?: boolean } | null)?.leafFromProfile)

  const toProfileRef = useRef(toProfile)
  toProfileRef.current = toProfile
  const back = useCallback(() => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) navigate(-1)
    else toProfileRef.current()
  }, [navigate])

  return { back, swipe: fromProfile || !hasHistory }
}
