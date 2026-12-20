import { createElement, useState, type ComponentType } from 'react'
import { lazyWithRetry } from '@/lib/lazyWithRetry'

/**
 * The landing lives in its own chunk, so the app and the native builds do not
 * download it with the first load. main.tsx waits for `loadLanding` before it
 * mounts React on "/": the prerendered page stays on screen until the real one
 * can replace it, with no loading state in between.
 */
let Ready: ComponentType | null = null

export const loadLanding = () =>
  import('@/pages/Landing').then((mod) => {
    Ready = mod.default
    return mod
  })

const LazyLanding = lazyWithRetry(loadLanding)

export function LandingRoute() {
  // Chosen once per mount: swapping lazy for ready would remount the page.
  const [Page] = useState<ComponentType>(() => Ready ?? LazyLanding)
  return createElement(Page)
}
