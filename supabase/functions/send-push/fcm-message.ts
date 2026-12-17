import type { PushPayload } from './push-payload.ts'

/**
 * The FCM v1 message for one device.
 *
 * No `click_action`: it names an activity intent filter, and the Android app
 * never declared one. Until 2026-12-17 it said 'FCM_PLUGIN_ACTIVITY', so with
 * the app closed or in the background a tap on a push removed the notice and
 * opened nothing. Without it Android opens the app's launcher activity with
 * `data` as extras, which the push plugin hands to the page (data.url). This
 * also fixes the apps already installed.
 */
export function buildFcmMessage(fcmToken: string, payload: PushPayload) {
  return {
    message: {
      token: fcmToken,
      notification: { title: payload.title, body: payload.body },
      data: {
        url: payload.url,
        ...(payload.tag ? { tag: payload.tag } : {}),
      },
      android: {
        priority: 'high' as const,
        notification: {
          channel_id: 'hockia_notifications',
          // Same tag = the newer notice takes the older one's place, with sound.
          ...(payload.tag ? { tag: payload.tag } : {}),
        },
      },
      apns: {
        payload: { aps: { sound: 'default', badge: payload.badge ?? 1 } },
      },
    },
  }
}
