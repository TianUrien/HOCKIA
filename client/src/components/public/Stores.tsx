import { Capacitor } from '@capacitor/core'
import StoreBadges from '@/components/StoreBadges'

/** Both stores. They have no place inside the app itself. */
export default function Stores({ source }: { source: string }) {
  if (Capacitor.isNativePlatform()) return null
  return (
    <div data-store-badges={source}>
      <StoreBadges heightClass="h-11 lg:h-12" source={source} />
    </div>
  )
}
