import { useState, useEffect, useCallback } from 'react'
import { Capacitor, type PermissionState } from '@capacitor/core'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { androidPermission, askAndroid } from '@/lib/androidPushPermission'
import { logger } from '@/lib/logger'
import { forgetNativePushToken, registerNativePushToken, saveNativePushToken } from '@/lib/nativePush'

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

/** Convert a URL-safe base64 string to a Uint8Array (applicationServerKey format) */
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

/** True when running inside a Capacitor native shell (iOS/Android) */
const isNative = Capacitor.isNativePlatform()
const isAndroid = isNative && Capacitor.getPlatform() === 'android'

/** Web push is supported in browsers with service workers and VAPID key configured */
const isWebPushSupported =
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window &&
  !!VAPID_PUBLIC_KEY

/**
 * What the last check found for each member on this device, kept for the life
 * of the app. Every screen that mounts the hook starts from it, so a screen
 * that is rebuilt (the Inbox, on every return from a chat) does not start from
 * "not subscribed" and flash its reminder while the check runs again.
 */
interface KnownPushState {
  subscribed: boolean
  /** Native only: the phone's own answer. The web reads it synchronously. */
  permission?: NotificationPermission
}
const knownPushState = new Map<string, KnownPushState>()

function rememberPushState(userId: string, patch: Partial<KnownPushState>) {
  const before = knownPushState.get(userId)
  if (!before && patch.subscribed === undefined) return
  knownPushState.set(userId, { subscribed: false, ...before, ...patch })
}

function toPermission(receive: PermissionState): NotificationPermission {
  if (isAndroid) return androidPermission(receive)
  return receive === 'granted' ? 'granted' : receive === 'denied' ? 'denied' : 'default'
}

export function usePushSubscription() {
  const { user } = useAuthStore()
  const userId = user?.id ?? null
  const known = userId ? knownPushState.get(userId) : undefined
  const [permission, setPermission] = useState<NotificationPermission>(
    isNative
      ? known?.permission ?? 'default' // native permission is read from the Capacitor plugin (effects below)
      : typeof Notification !== 'undefined' ? Notification.permission : 'denied'
  )
  const [isSubscribed, setIsSubscribed] = useState(known?.subscribed ?? false)
  // False until this device's state is known. `isSubscribed` is false both
  // when the device is not subscribed and when nobody has checked yet; a
  // screen that asks the member to turn notifications on must wait for this.
  const [isChecked, setIsChecked] = useState(known !== undefined)
  const [loading, setLoading] = useState(false)

  const isSupported = isNative || isWebPushSupported

  // Check current subscription state on mount and when user changes
  useEffect(() => {
    if (!user) {
      setIsSubscribed(false)
      setIsChecked(false)
      return
    }
    const uid = user.id
    // Start from what is known for THIS member (the hook can outlive a
    // sign-out and sign-in), then confirm it below.
    const remembered = knownPushState.get(uid)
    setIsSubscribed(remembered?.subscribed ?? false)
    setIsChecked(remembered !== undefined)
    const settle = (subscribed: boolean, phonePermission?: NotificationPermission) => {
      rememberPushState(uid, phonePermission ? { subscribed, permission: phonePermission } : { subscribed })
      if (phonePermission) setPermission(phonePermission)
      setIsSubscribed(subscribed)
      setIsChecked(true)
    }

    if (isNative) {
      // Native: this DEVICE is subscribed when the phone allows notifications
      // and the account has a token for this platform. A token from another
      // phone must not count: it hid the ask on every new device.
      let cancelled = false
      void (async () => {
        let phonePermission: NotificationPermission | undefined
        try {
          const { PushNotifications } = await import('@capacitor/push-notifications')
          const { receive } = await PushNotifications.checkPermissions()
          phonePermission = toPermission(receive)
          if (receive !== 'granted') {
            if (!cancelled) settle(false, phonePermission)
            return
          }
        } catch {
          // Plugin unavailable: fall through to the stored-token check.
        }
        try {
          const { data, error } = await supabase
            .from('push_subscriptions')
            .select('id')
            .eq('profile_id', uid)
            .eq('platform', Capacitor.getPlatform())
            .not('fcm_token', 'is', null)
            .limit(1)
          if (cancelled) return
          // A read that failed (offline) says nothing about this device: keep
          // what was known instead of calling a subscribed phone unsubscribed.
          if (error || !data) return
          settle(data.length > 0, phonePermission)
        } catch {
          // Same as a failed read.
        }
      })()
      return () => { cancelled = true }
    }

    if (!isWebPushSupported) {
      settle(false)
      return
    }

    let cancelled = false
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((sub) => {
        if (!cancelled) settle(!!sub)
      })
      .catch(() => { /* no service worker answer: stays unknown */ })
    return () => { cancelled = true }
  }, [isSupported, user])

  // Sync permission state (WEB only). The web Notification.permission API
  // reports 'denied' inside the iOS/Android WebView, which would wrongly mark
  // native push as "blocked" — so native reads the real permission from the
  // Capacitor plugin instead (effect below).
  useEffect(() => {
    if (isNative) return
    if (typeof Notification !== 'undefined') {
      setPermission(Notification.permission)
    }
  }, [isSubscribed])

  // Native: read the actual notification permission from the Capacitor plugin
  // (granted / denied / prompt) so the Settings toggle + PushPrompt aren't
  // wrongly disabled on iOS/Android. Without this, permission is stuck at
  // 'denied' (the web API) and no native device can ever register a token.
  useEffect(() => {
    if (!isNative) return
    let cancelled = false
    import('@capacitor/push-notifications')
      .then(async ({ PushNotifications }) => {
        const { receive } = await PushNotifications.checkPermissions()
        if (!cancelled) {
          setPermission(toPermission(receive))
          if (userId) rememberPushState(userId, { permission: toPermission(receive) })
        }
      })
      .catch(() => { /* plugin unavailable — keep optimistic 'default' */ })
    return () => { cancelled = true }
  }, [isSubscribed, userId])

  const subscribe = useCallback(async () => {
    if (!isSupported || !user) return

    setLoading(true)
    try {
      if (isNative) {
        // ---- Native (Capacitor) FCM registration ----
        const { PushNotifications } = await import('@capacitor/push-notifications')

        const { receive } = await PushNotifications.checkPermissions()
        let answer: NotificationPermission
        if (isAndroid) {
          answer = await askAndroid(receive, () => PushNotifications.requestPermissions())
        } else {
          const asked = receive === 'prompt' ? await PushNotifications.requestPermissions() : { receive }
          answer = asked.receive === 'granted' ? 'granted' : 'denied'
        }

        if (answer !== 'granted') {
          logger.info('[Push] Native permission not granted')
          setPermission(answer)
          rememberPushState(user.id, { subscribed: false, permission: answer })
          setIsChecked(true)
          return
        }
        setPermission('granted')

        // Attach the registration listeners BEFORE register(), and AWAIT
        // addListener so they're actually wired up first. Otherwise the
        // 'registration' event (the device token) can fire before the listener
        // exists and is missed — leaving the toggle stuck "loading" until the
        // 15s timeout, with no token ever saved. (This was the iOS push bug:
        // the permission prompt appeared but enabling never completed.)
        const fcmToken = await registerNativePushToken()
        await saveNativePushToken(user.id, fcmToken)

        setIsSubscribed(true)
        setIsChecked(true)
        rememberPushState(user.id, { subscribed: true, permission: 'granted' })
        logger.info('[Push] Native FCM registered')
      } else {
        // ---- Web Push (VAPID) registration ----
        if (!VAPID_PUBLIC_KEY) return

        const result = await Notification.requestPermission()
        setPermission(result)

        if (result !== 'granted') {
          logger.info('[Push] Permission denied by user')
          return
        }

        const registration = await navigator.serviceWorker.ready
        let subscription = await registration.pushManager.getSubscription()

        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
          })
        }

        const subJson = subscription.toJSON()
        const endpoint = subscription.endpoint
        const p256dh = subJson.keys?.p256dh
        const auth = subJson.keys?.auth

        if (!endpoint || !p256dh || !auth) {
          throw new Error('Invalid push subscription: missing keys')
        }

        const { error } = await supabase
          .from('push_subscriptions')
          .upsert(
            {
              profile_id: user.id,
              endpoint,
              p256dh,
              auth,
              platform: 'web',
              user_agent: navigator.userAgent,
            },
            { onConflict: 'profile_id,endpoint' }
          )

        if (error) throw error

        setIsSubscribed(true)
        setIsChecked(true)
        rememberPushState(user.id, { subscribed: true })
        logger.info('[Push] Web push subscribed')
      }
    } catch (err) {
      logger.error('[Push] Subscribe failed:', err)
      throw err
    } finally {
      setLoading(false)
    }
  }, [isSupported, user])

  const unsubscribe = useCallback(async () => {
    if (!user) return

    setLoading(true)
    try {
      if (isNative) {
        // Remove all native subscriptions for this user
        await supabase
          .from('push_subscriptions')
          .delete()
          .eq('profile_id', user.id)
          .not('fcm_token', 'is', null)
        forgetNativePushToken()
      } else {
        // Unsubscribe from PushManager
        const registration = await navigator.serviceWorker.ready
        const subscription = await registration.pushManager.getSubscription()

        if (subscription) {
          const endpoint = subscription.endpoint
          await subscription.unsubscribe()

          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('profile_id', user.id)
            .eq('endpoint', endpoint)
        }
      }

      setIsSubscribed(false)
      setIsChecked(true)
      rememberPushState(user.id, { subscribed: false })
      logger.info('[Push] Unsubscribed successfully')
    } catch (err) {
      logger.error('[Push] Unsubscribe failed:', err)
      throw err
    } finally {
      setLoading(false)
    }
  }, [user])

  return {
    isSupported,
    permission,
    isSubscribed,
    isChecked,
    loading,
    subscribe,
    unsubscribe,
  }
}
