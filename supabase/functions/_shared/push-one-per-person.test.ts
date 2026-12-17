import { assertEquals, assertNotEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { buildPushPayload } from '../send-push/push-payload.ts'

// Founder rule, 2026-12-17: pushes with the same tag replace each other on the
// phone, so two requests must never share one.
const ONE = 'aaaaaaaa-0000-4000-8000-000000000001'
const TWO = 'aaaaaaaa-0000-4000-8000-000000000002'
const tag = (kind: string, meta: Record<string, unknown> = {}, source: string | null = null, actor = 'p1') =>
  buildPushPayload(kind, meta, 'A member', actor, 'en', source).tag

Deno.test('each request, applicant, reference and invitation keeps its own notice', () => {
  for (const kind of [
    'friend_request_received', 'friend_request_accepted', 'reference_request_received', 'reference_request_accepted',
    'reference_updated', 'reference_request_rejected', 'ambassador_request_received', 'ambassador_request_accepted',
    'club_invitation_received', 'club_invitation_accepted', 'vacancy_application_received',
  ]) {
    const meta = { opportunity_id: 'same-opportunity' }
    assertNotEquals(tag(kind, meta, ONE), tag(kind, meta, TWO), kind)
    // The same one sent twice replaces itself; without an id nothing is replaced.
    assertEquals(tag(kind, meta, ONE), tag(kind, meta, ONE), kind)
    assertEquals(tag(kind, meta, null), undefined, kind)
    // Apple keeps 64 bytes of plain ASCII: the whole tag must fit.
    assertEquals(/^[\x21-\x7E]{1,64}$/.test(tag(kind, meta, ONE) ?? ''), true, kind)
  }
  assertEquals(tag('vacancy_application_received', { batched: true }, ONE), undefined)
})

Deno.test('a chat, the comments on one post, views and likes share one notice', () => {
  assertEquals(tag('message_received', { conversation_id: ONE }, 'm1'), tag('message_received', { conversation_id: ONE }, 'm2'))
  assertNotEquals(tag('message_received', { conversation_id: ONE }), tag('message_received', { conversation_id: TWO }))
  assertEquals(tag('user_post_comment_received', { post_id: ONE }, 'c1', 'p1'), tag('user_post_comment_received', { post_id: ONE }, 'c2', 'p2'))
  assertNotEquals(tag('user_post_comment_received', { post_id: ONE }), tag('user_post_comment_received', { post_id: TWO }))
  for (const kind of ['profile_viewed', 'profile_comment_like']) assertEquals(tag(kind, {}, ONE, 'p1'), tag(kind, {}, TWO, 'p2'), kind)
  for (const kind of ['message_received', 'conversation_started', 'user_post_comment_received', 'feed_item_comment_received']) assertEquals(tag(kind), undefined, kind)
})

Deno.test('profile comments and recruiting updates are one per person, opportunities one each', () => {
  for (const [kind, meta] of [['profile_comment_created', {}], ['profile_comment_reply', {}], ['recruiting_update', { event: 'application_withdrawn' }]] as const) {
    assertNotEquals(tag(kind, meta, null, ONE)?.slice(0, 64), tag(kind, meta, null, TWO)?.slice(0, 64), kind)
    assertEquals(buildPushPayload(kind, meta, 'A member', null).tag, undefined, kind)
  }
  assertNotEquals(tag('opportunity_published', { opportunity_id: ONE }), tag('opportunity_published', { opportunity_id: TWO }))
})
