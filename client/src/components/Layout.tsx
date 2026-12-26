import { Suspense, type ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import MobileBottomNav from './MobileBottomNav'
import NotificationBridge from './NotificationBridge'
import NotificationsDrawerLoader from './NotificationsDrawerLoader'
import NavDrawer from './nav/NavDrawer'

// The swipe is the iPhone app's alone: nobody else downloads it.
const IosEdgeBack = lazyWithRetry(() => import('./nav/IosEdgeBack'))

interface LayoutProps {
  children: ReactNode
  className?: string
}

/** Prerender snapshot (scripts/prerender-landing.mjs): overlays must never be baked into the static landing HTML. */
const IS_PRERENDER = typeof window !== 'undefined' && (window as unknown as { __PRERENDER__?: boolean }).__PRERENDER__ === true

export default function Layout({ children, className = '' }: LayoutProps) {
  return (
    <div className="flex min-h-screen-dvh flex-col">
      <NotificationBridge />
      {!IS_PRERENDER && <NotificationsDrawerLoader />}
      {!IS_PRERENDER && <NavDrawer />}
      {Capacitor.getPlatform() === 'ios' && <Suspense fallback={null}><IosEdgeBack /></Suspense>}
      {/* Main content area */}
      <main className={`flex flex-1 min-h-0 flex-col ${className}`}>
        {children}
      </main>

      {/* Mobile Bottom Navigation - Instagram style */}
      <MobileBottomNav />
    </div>
  )
}
