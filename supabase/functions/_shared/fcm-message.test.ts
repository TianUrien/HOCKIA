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
  assertEquals(message.apns.payload.aps.badge, 3)
})
<<<<<<< HEAD

Deno.test('Android replaces only notices about the same thing (2026-12-17)', () => {
  const id = 'aaaaaaaa-0000-4000-8000-000000000001'
  const tag = (t?: string) => (buildFcmMessage('t', { ...payload, tag: t }).message.android.notification as { tag?: string }).tag
  for (const t of [`msg-${id}`, `friend-request-${id}`, `application-${id}`, `post-comment-${id}`, `recruiting-${id}-signing_marked`, 'profile-viewed', 'comment-like']) assertEquals(tag(t), t)
  // Shared by different things: they stay apart, as before.
  for (const t of ['announcement', 'application-status', 'brand-offer-review', 'applications-expired', undefined]) assertEquals(tag(t), undefined)
})
=======
>>>>>>> origin/staging
