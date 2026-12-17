import { assert, assertEquals, assertNotEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { buildPushPayload } from '../send-push/push-payload.ts'

// Founder rule, 2026-12-17: one notice per person. Pushes with the same tag
// replace each other on the phone, so two people must never share one.
const A = '11111111-1111-4111-8111-111111111111'
const B = '11111111-1111-4111-8111-222222222222'
const ONE = { post_id: 'aaaaaaaa-0000-4000-8000-000000000001', feed_item_id: 'aaaaaaaa-0000-4000-8000-000000000001', opportunity_id: 'aaaaaaaa-0000-4000-8000-000000000001', event: 'application_withdrawn' }
const OTHER = { post_id: 'bbbbbbbb-0000-4000-8000-000000000002', feed_item_id: 'bbbbbbbb-0000-4000-8000-000000000002', opportunity_id: 'bbbbbbbb-0000-4000-8000-000000000002', event: 'application_withdrawn' }
// What Apple keeps of a collapse id (send-push/apns.ts).
const tagOf = (kind: string, meta: Record<string, unknown>, actor: string | null) => buildPushPayload(kind, meta, 'A member', actor).tag?.slice(0, 64)

const PER_PERSON = [
  'friend_request_received', 'friend_request_accepted',
  'reference_request_received', 'reference_request_accepted', 'reference_updated', 'reference_request_rejected',
  'ambassador_request_received', 'ambassador_request_accepted', 'club_invitation_received', 'club_invitation_accepted',
  'profile_comment_created', 'profile_comment_reply', 'user_post_comment_received', 'feed_item_comment_received',
  'vacancy_application_received', 'recruiting_update',
]

Deno.test('two people never replace each other; the same person does', () => {
  for (const kind of PER_PERSON) {
    const tag = tagOf(kind, ONE, A)
    assert(tag && /^[\x21-\x7E]+$/.test(tag), kind)
    assertEquals(tagOf(kind, ONE, A), tag, kind)
    assertNotEquals(tagOf(kind, ONE, B), tag, kind)
    // Nobody known: its own notice.
    assertEquals(tagOf(kind, ONE, null), undefined, kind)
  }
})

Deno.test('one person on two posts or two opportunities leaves two notices', () => {
  for (const kind of ['user_post_comment_received', 'feed_item_comment_received', 'vacancy_application_received', 'opportunity_published']) {
    assertNotEquals(tagOf(kind, ONE, A), tagOf(kind, OTHER, A), kind)
  }
})

Deno.test('a chat, the daily views and likes keep a single notice', () => {
  assertEquals(tagOf('message_received', { conversation_id: 'c1' }, A), 'msg-c1')
  assertNotEquals(tagOf('message_received', { conversation_id: 'c2' }, B), 'msg-c1')
  for (const kind of ['profile_viewed', 'profile_comment_like']) assertEquals(tagOf(kind, {}, A), tagOf(kind, {}, B), kind)
})
