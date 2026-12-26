import { useEffect, useState, type ComponentType } from 'react'
import { useAuthStore } from '@/lib/auth'
import { useNotificationStore } from '@/lib/notifications'
import { importInBackground, isStaleChunkRecoveryRunning } from '@/lib/swUpdate'

/**
 * The bell panel starts closed and only a member has one, so its code comes
 * right after the first screen instead of with it (first-load budget). It is
 * mounted closed, so the first opening slides in as always. If that download
 * fails nothing visible happens: tapping the bell asks for it again, and only
 * that one may start the stale-page recovery (a reload).
 */
export default function NotificationsDrawerLoader() {
  const signedIn = useAuthStore((state) => Boolean(state.user))
  const isOpen = useNotificationStore((state) => state.isDrawerOpen)
  const [Drawer, setDrawer] = useState<ComponentType | null>(null)

  useEffect(() => {
    if (!signedIn || Drawer) return
    let live = true
    const load = () => import('./NotificationsDrawer')
    void (isOpen ? load() : importInBackground(load))
      .then((mod) => mod?.default, () => undefined)
      .then((panel) => {
        if (!live) return
        if (panel) setDrawer(() => panel)
        // It could not open: back to closed, so the next tap asks again instead of closing nothing.
        else if (isOpen && !isStaleChunkRecoveryRunning()) useNotificationStore.getState().toggleDrawer(false)
      })
    return () => { live = false }
  }, [signedIn, isOpen, Drawer])

  return signedIn && Drawer ? <Drawer /> : null
}
