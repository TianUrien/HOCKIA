import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { buildFcmMessage } from '../send-push/fcm-message.ts'

const payload = { title: 'New Message', body: 'A player sent you a message', url: '/messages/1', tag: 'message_received' }

Deno.test('an Android push names no click action, so a tap opens the app (2026-12-17)', () => {
  assert(!JSON.stringify(buildFcmMessage('t', payload)).includes('click_action'))
})

Deno.test('an Android push carries the path, the tag and the app channel', () => {
  const { message } = buildFcmMessage('t', { ...payload, badge: 3 })
  assertEquals(message.token, 't')
  assertEquals(message.notification, { title: payload.title, body: payload.body })
  assertEquals(message.data, { url: '/messages/1', tag: 'message_received' })
  assertEquals(message.android.notification.channel_id, 'hockia_notifications')
  // Android replaces a notice with the same tag, as iPhone does.
  assertEquals(message.android.notification.tag, 'message_received')
  assertEquals('tag' in buildFcmMessage('t', { ...payload, tag: undefined }).message.android.notification, false)
  assertEquals(message.apns.payload.aps.badge, 3)
})
