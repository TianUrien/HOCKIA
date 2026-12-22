import { useEffect, useState } from 'react'

/** How long a notifications control waits for this device's state before it lets the member act. */
export const PUSH_STATE_WAIT_MS = 3000

/**
 * True while a notifications switch should hold still: the device can have
 * notifications and its state is not known yet (fault 54, same rule as the
 * Inbox row in fault 52). A switch drawn before the check answers showed
 * "off" for an instant. The wait is bounded: a check that never answers (no
 * network, no service worker) must not leave the switch locked.
 */
export function usePushStatePending(push: { isSupported: boolean; isChecked: boolean }): boolean {
  const [waitedOut, setWaitedOut] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setWaitedOut(true), PUSH_STATE_WAIT_MS)
    return () => clearTimeout(id)
  }, [])
  return push.isSupported && !push.isChecked && !waitedOut
}
