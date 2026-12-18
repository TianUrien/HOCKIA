/**
 * Mounts the native deep-link router and the one-time Install Referrer
 * capture. Renders nothing; native only.
 *
 * Cold start: App.getLaunchUrl() → navigate. Warm: appUrlOpen events.
 * Both record the touch first so a tagged link that opens the app is the
 * session's source (and, on a fresh install, the first touch upgrade).
 *
 * The launch link is opened once per app run. Under BrowserRouter
 * `useNavigate` returns a new function after every navigation; with it as
 * the effect's dependency the effect ran again after each screen change,
 * read the same launch link and went back to it. A member who opened the
 * app from a shared profile link could not leave that page: Back, tabs and
 * Message all returned to it (1.17 to 1.3.29 / 1.30, found 2026-12-18).
 * The effect now runs once and reads `navigate` from a ref.
 */

import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { App } from '@capacitor/app'
import type { PluginListenerHandle } from '@capacitor/core'
import { IS_NATIVE } from '@/lib/isNative'
import { resolveDeepLink } from '@/lib/deepLinkRouter'
import { recordDeepLinkTouch } from '@/lib/attribution'
import { captureInstallReferrer } from '@/lib/installReferrer'
import { logger } from '@/lib/logger'

/** Once per app run (module scope survives remounts, not a relaunch). */
let launchLinkOpened = false

export default function NativeDeepLinkRouter() {
  const navigate = useNavigate()
  const location = useLocation()
  const navigateRef = useRef(navigate)
  const hereRef = useRef(location.pathname + location.search)

  useEffect(() => {
    navigateRef.current = navigate
    hereRef.current = location.pathname + location.search
  }, [navigate, location.pathname, location.search])

  useEffect(() => {
    if (!IS_NATIVE) return
    let handle: PluginListenerHandle | null = null
    let disposed = false

    const open = (url: string | null | undefined) => {
      const target = resolveDeepLink(url)
      if (!target) return
      // A link to the screen already showing (Android can deliver the launch
      // link both ways) replaces it, so Back never meets the same page twice,
      // and it is not counted as a second touch.
      const already = hereRef.current === target.to
      if (!already) recordDeepLinkTouch(target.url)
      navigateRef.current(target.to, { replace: already })
      // Both deliveries can land before the location effect runs.
      hereRef.current = target.to
    }

    void captureInstallReferrer()

    App.getLaunchUrl()
      .then((launch) => {
        if (disposed || launchLinkOpened) return
        launchLinkOpened = true
        open(launch?.url)
      })
      .catch((err) => logger.warn('[deepLink] getLaunchUrl failed', err))

    App.addListener('appUrlOpen', (event) => open(event.url))
      .then((h) => { if (disposed) void h.remove(); else handle = h })
      .catch((err) => logger.warn('[deepLink] listener failed', err))

    return () => {
      disposed = true
      if (handle) void handle.remove()
    }
  }, [])

  return null
}
