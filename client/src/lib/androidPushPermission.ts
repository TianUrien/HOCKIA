import type { PermissionState } from '@capacitor/core'

/**
 * Android 13 and newer: what the phone's answer about notifications means.
 *
 * Capacitor says "denied" in two different cases: the member refused for good,
 * and the member closed the system's dialog without choosing (Back). In the
 * second one Android shows the dialog again when asked, so the app must not
 * tell them that the phone blocks Hockia. A phone counts as blocked only once
 * the system refused without showing its dialog, or after a second refusal.
 */
const BLOCKED_KEY = 'hockia-android-push-blocked'
/** Nobody can read and close the dialog this fast: the system answered by itself. */
const NO_DIALOG_MS = 1000

function isBlocked(): boolean {
  try { return localStorage.getItem(BLOCKED_KEY) === '1' } catch { return false }
}
function setBlocked(blocked: boolean): void {
  try {
    if (blocked) localStorage.setItem(BLOCKED_KEY, '1')
    else localStorage.removeItem(BLOCKED_KEY)
  } catch { /* storage blocked: the next tap asks the system again */ }
}

/** The phone's state, from what Capacitor remembers and what the last ask showed. */
export function androidPermission(state: PermissionState): NotificationPermission {
  if (state === 'granted') { setBlocked(false); return 'granted' }
  return state === 'denied' && isBlocked() ? 'denied' : 'default'
}

/** Always asks the system, also when Capacitor remembers a "denied". */
export async function askAndroid(before: PermissionState, ask: () => Promise<{ receive: PermissionState }>): Promise<NotificationPermission> {
  if (before === 'granted') return androidPermission(before)
  const started = Date.now()
  const { receive } = await ask()
  if (receive === 'denied') setBlocked(before === 'prompt-with-rationale' || Date.now() - started < NO_DIALOG_MS)
  return androidPermission(receive)
}
