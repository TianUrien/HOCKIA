/**
 * Device tracking, fire and forget.
 *
 * Records where the member runs HOCKIA (platform plus surface: native app,
 * browser tab or installed web app) in `user_devices`, and keeps
 * `profiles.last_platform` current. At most once per browser session and
 * member. The native app also sends its own version, so the portal can count
 * how many members already run a given build before a feature opens.
 *
 * Call it only once the member's profile row is known to exist:
 * `user_devices.profile_id` references `profiles`, so an earlier call fails.
 */

import { supabase } from '@/lib/supabase'
import { detectPlatform } from '@/lib/detectPlatform'
import { getAppVersion, getRuntimePlatform } from '@/lib/appVersion'

const DEVICE_TRACKED_KEY = 'hockia-device-tracked'

export type DeviceSurface = 'app' | 'browser' | 'installed_web'

/** The surface, from what the runtime knows for certain (never the user agent). */
export function deviceSurface(): DeviceSurface {
  const runtime = getRuntimePlatform()
  if (runtime === 'ios-native' || runtime === 'android-native') return 'app'
  return runtime === 'pwa' ? 'installed_web' : 'browser'
}

interface RpcResult { error: { code?: string } | null }
type TrackRpc = (fn: 'track_user_device', args: Record<string, unknown>) => PromiseLike<RpcResult>

/** The bundled version, or null when the shell cannot say. Never throws. */
async function appVersion(): Promise<string | null> {
  try {
    return (await getAppVersion())?.version?.trim() || null
  } catch {
    return null
  }
}

/** In flight, so two auth events in the same tick make one call. */
let inFlightFor: string | null = null

/** Test seam: forget what this page load has tracked. */
export function resetDeviceTrackingForTests(): void {
  inFlightFor = null
}

export function trackUserDevice(userId: string): void {
  if (typeof window === 'undefined' || !userId) return
  if (inFlightFor === userId) return
  try {
    if (sessionStorage.getItem(DEVICE_TRACKED_KEY) === userId) return
  } catch {
    // Storage unavailable (private mode): track anyway, once per page load.
  }

  const surface = deviceSurface()
  const base = {
    p_platform: detectPlatform(),
    p_user_agent: navigator.userAgent,
    p_is_pwa: surface === 'installed_web',
  }
  // RPC not in the generated types.
  const rpc = supabase.rpc.bind(supabase) as unknown as TrackRpc

  inFlightFor = userId
  void (async () => {
    let done = false
    try {
      // Only the native app has a version; the web is always the latest.
      const version = surface === 'app' ? await appVersion() : null
      // Newest shape first. A database that does not know an argument yet
      // (the web can be released a moment before a migration, or a migration
      // rolled back) answers PGRST202: record with what it does know.
      const shapes = [
        ...(version ? [{ ...base, p_surface: surface, p_app_version: version }] : []),
        { ...base, p_surface: surface },
        base,
      ]
      let error: RpcResult['error'] = null
      for (const args of shapes) {
        ;({ error } = await rpc('track_user_device', args))
        if (error?.code !== 'PGRST202') break
      }
      // supabase-js resolves with `{ error }`, it does not throw. Only a call
      // that worked counts as done; a failed one is retried on the next
      // session start.
      if (!error) {
        done = true
        try {
          sessionStorage.setItem(DEVICE_TRACKED_KEY, userId)
        } catch {
          // Nothing to remember it in; the in-flight guard is enough.
        }
      }
    } catch {
      // Network failure: retried on the next session start.
    } finally {
      // After a success the guard stays set, so a page with no storage still
      // tracks once; after a failure it is cleared so a later call can retry.
      if (!done) inFlightFor = null
    }
  })()
}
