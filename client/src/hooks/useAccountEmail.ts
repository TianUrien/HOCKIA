import { useEffect } from 'react'
import { useAuthStore } from '@/lib/auth'
import { checkPendingEmail, pendingEmail } from '@/lib/accountEmail'

/** The account's email, or the one waiting to be confirmed. Looks again whenever the member comes back. */
export function useAccountEmail() {
  const user = useAuthStore((s) => s.user)
  const pending = pendingEmail(user)
  useEffect(() => {
    if (!pending) return
    const look = () => { if (document.visibilityState === 'visible') void checkPendingEmail() }
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [pending])
  return { missing: Boolean(user) && !user?.email, pending }
}
