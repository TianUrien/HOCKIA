import { useEffect, useState, type ComponentType } from 'react'
import { useAuthStore } from '@/lib/auth'
import { useNotificationStore } from '@/lib/notifications'

/**
 * The bell panel starts closed and only a member has one, so its code comes
 * right after the first screen instead of with it (first-load budget). It is
 * mounted closed, so the first opening slides in as always. If the download
 * fails nothing breaks: tapping the bell asks for it again.
 */
export default function NotificationsDrawerLoader() {
  const signedIn = useAuthStore((state) => Boolean(state.user))
  const isOpen = useNotificationStore((state) => state.isDrawerOpen)
  const [Drawer, setDrawer] = useState<ComponentType | null>(null)

  useEffect(() => {
    if (!signedIn || Drawer) return
    let live = true
    import('./NotificationsDrawer')
      .then((mod) => { if (live && mod?.default) setDrawer(() => mod.default) })
      .catch(() => {})
    return () => { live = false }
  }, [signedIn, isOpen, Drawer])

  return signedIn && Drawer ? <Drawer /> : null
}
