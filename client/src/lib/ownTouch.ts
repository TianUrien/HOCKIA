import type { TouchEvent } from 'react'

/**
 * False for a touch on a sheet or menu this screen opened. Those are drawn
 * elsewhere in the page (portals), but React still sends their touches to the
 * screen that opened them: scrolling the report's reasons turned the profile
 * behind, and the second scroll closed the report (fault 90). A screen that
 * moves under the finger starts only from its own touches.
 */
export const isOwnTouch = (e: TouchEvent): boolean => e.target instanceof Node && e.currentTarget.contains(e.target)
