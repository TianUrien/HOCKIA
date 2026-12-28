import { useEffect } from 'react'

/**
 * Keeps the phone from locking itself while `active` (a long video going up:
 * the lock would pause it). The system lets go when the app is left, so it is
 * asked for again on return. Where it is not supported nothing happens.
 */
export function useKeepScreenAwake(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    let over = false
    let lock: WakeLockSentinel | null = null
    const ask = () => {
      if (over || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      navigator.wakeLock.request('screen').then((given) => {
        if (over) void given.release().catch(() => {})
        else lock = given
      }).catch(() => { /* battery saver, or not allowed: the upload still pauses and goes on */ })
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release().catch(() => {})
    }
  }, [active])
}
