import type { PushPayload } from './push-payload.ts'

/**
 * Where a newer notice takes the older one's place on Android (with sound).
 * The other tags are shared by different things and were never sent to the
 * system here, so those notices stay apart as they always did.
 */
const REPLACES = /^(?:friend-request|friend-accepted|reference-(?:request|accepted|updated|rejected)|ambassador-(?:invite|accepted)|club-(?:invite|joined)|application|msg|post-comment|feed-comment)-[0-9a-f]{8}-|^(?:profile-viewed|comment-like)$/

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
          ...(payload.tag && REPLACES.test(payload.tag) ? { tag: payload.tag } : {}),
        },
      },
      apns: {
        payload: { aps: { sound: 'default', badge: payload.badge ?? 1 } },
      },
    },
  }
}
