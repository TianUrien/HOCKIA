import { createElement, useState, type ComponentType } from 'react'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { publicPath } from '@/lib/publicHome'

/**
 * The pages of the public site that arrive already painted (built by
 * scripts/prerender-landing.mjs). Each lives in its own chunk, so the app and
 * the native builds do not download it with the first load. main.tsx waits for
 * `loadPublicPage` before it mounts React: the prerendered page stays on screen
 * until the real one can replace it, with no loading state in between.
 */
function publicRoute(load: () => Promise<{ default: ComponentType }>) {
  let Ready: ComponentType | null = null
  const loadPage = () => load().then((mod) => {
    Ready = mod.default
    return mod
  })
  const LazyPage = lazyWithRetry(loadPage)
  function Route() {
    // Chosen once per mount: swapping lazy for ready would remount the page.
    const [Page] = useState<ComponentType>(() => Ready ?? LazyPage)
    return createElement(Page)
  }
  return { load: loadPage, Route }
}

const landing = publicRoute(() => import('@/pages/Landing'))
const about = publicRoute(() => import('@/pages/AboutPage'))
const faq = publicRoute(() => import('@/pages/FaqPage'))
const developers = publicRoute(() => import('@/pages/DevelopersPage'))

export const LandingRoute = landing.Route
export const AboutRoute = about.Route
export const FaqRoute = faq.Route
export const DevelopersRoute = developers.Route

const LOADERS: Record<string, () => Promise<unknown>> = {
  '/': landing.load, '/about': about.load, '/faq': faq.load, '/developers': developers.load,
}

/** The chunk of the prerendered page at this address; null when it is not one. */
export function loadPublicPage(pathname: string): Promise<unknown> | null {
  return LOADERS[publicPath(pathname, 'en')]?.() ?? null
}
