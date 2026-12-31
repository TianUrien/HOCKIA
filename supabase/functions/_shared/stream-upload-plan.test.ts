import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { cloudflareErrors, planStreamUpload } from './stream-upload-plan.ts'

const now = Date.parse('2026-12-28T10:00:00.123Z')
const MB = 1024 * 1024

Deno.test('a known length holds that length and a small margin, never 120 minutes', () => {
  assertEquals(planStreamUpload({ limitSeconds: 7200, fileSize: 80 * MB, durationSeconds: 50, now }).maxDurationSeconds, 63)
  assertEquals(planStreamUpload({ limitSeconds: 7200, fileSize: 900 * MB, durationSeconds: 5400, now }).maxDurationSeconds, 5680)
})

Deno.test('installed apps send only the size: a heavily compressed match still fits', () => {
  // 90 minutes at 0.35 Mbit/s.
  const match = planStreamUpload({ limitSeconds: 7200, fileSize: (5400 * 350_000) / 8, now })
  assertEquals(match.maxDurationSeconds >= 5400, true)
  assertEquals(planStreamUpload({ limitSeconds: 7200, fileSize: 60 * MB, now }).maxDurationSeconds, 1678)
})

Deno.test('never above the kind limit, never under a minute, odd lengths are ignored', () => {
  assertEquals(planStreamUpload({ limitSeconds: 600, fileSize: 900 * MB, now }).maxDurationSeconds, 600)
  assertEquals(planStreamUpload({ limitSeconds: 180, fileSize: 10 * MB, durationSeconds: 9000, now }).maxDurationSeconds, 180)
  assertEquals(planStreamUpload({ limitSeconds: 600, fileSize: 1000, durationSeconds: 3, now }).maxDurationSeconds, 60)
  for (const durationSeconds of [0, -5, Infinity, NaN, '50', null]) {
    assertEquals(planStreamUpload({ limitSeconds: 7200, fileSize: 60 * MB, durationSeconds, now }).maxDurationSeconds, 1678)
  }
})

Deno.test('the link lasts two hours, longer for a large file on a slow phone, never over six', () => {
  assertEquals(planStreamUpload({ limitSeconds: 600, fileSize: 20 * MB, now }).expiry, '2026-12-28T12:00:00Z')
  assertEquals(planStreamUpload({ limitSeconds: 7200, fileSize: 300 * MB, now }).expiry, '2026-12-28T12:47:47Z')
  assertEquals(planStreamUpload({ limitSeconds: 7200, fileSize: 1024 * MB, now }).expiry, '2026-12-28T16:00:00Z')
})

Deno.test('Sentry gets the code and the message of the refusal', () => {
  assertEquals(cloudflareErrors('{"errors":[{"code":10011,"message":"out of storage"}]}'), '10011 out of storage')
  assertEquals(cloudflareErrors('<html>bad gateway'), '<html>bad gateway')
  assertEquals(cloudflareErrors(''), 'empty answer')
  assertEquals(cloudflareErrors('{}'), 'no error listed')
})
