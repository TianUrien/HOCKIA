/**
 * A wizard whose "Continue" and final button are the same button in the same
 * place (fault 94, iPhone, 2026-12-31): two quick taps on "Continue" must not
 * reach the last step AND act on it. The last step's action is ignored for a
 * moment after the step appears, and for any press that began before it.
 * Nothing changes on screen and nothing is asked.
 */
export const LAST_STEP_GUARD_MS = 700

export interface LastStepGuard {
  /** The last step has just appeared. */
  shown: () => void
  /** A finger or the mouse went down on the button. */
  pressBegan: () => void
  /** The button was activated (tap, click, Enter). True when the last step may act. Call once per activation. */
  allows: () => boolean
}

export function createLastStepGuard(now: () => number = () => performance.now()): LastStepGuard {
  let shownAt = Number.NEGATIVE_INFINITY
  let pressAt: number | null = null
  return {
    shown: () => { shownAt = now() },
    pressBegan: () => { pressAt = now() },
    allows: () => {
      // The press belongs to this activation only: a later Enter has none.
      const press = pressAt
      pressAt = null
      return now() - shownAt >= LAST_STEP_GUARD_MS && (press === null || press >= shownAt)
    },
  }
}
