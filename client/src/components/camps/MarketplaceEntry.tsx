import { Navigate } from 'react-router-dom'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useAuthStore } from '@/lib/auth'
import { campsPageOn } from '@/lib/campsSwitch'
import { lazyWithRetry } from '@/lib/lazyWithRetry'

const CampsPage = lazyWithRetry(() => import('@/pages/CampsPage'))

/**
 * /marketplace: Camps & brands for members on phones while the switch is on;
 * for everyone else, and in installed apps from before it, Community › Brands.
 */
export function MarketplaceEntry() {
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const { user, profile, loading } = useAuthStore()
  if (campsPageOn() && isPhone) {
    // A cold open knows who it is a moment later: don't send a member away meanwhile.
    if (loading || (user && !profile)) return null
    if (user) return <CampsPage />
  }
  return <Navigate to="/community/brands" replace />
}
