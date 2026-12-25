// Run: deno test --allow-env --allow-read supabase/functions/_shared/suppression.test.ts
// The rule itself is in the database: supabase/tests/security/email_stopped_addresses.probe.sql
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { getSuppressedSet, isSuppressed } from './suppression.ts'

function fake(stopped: string[], failures = 0) {
  const asked: string[][] = []
  const client = {
    rpc: (fn: string, args: { p_emails: string[] }) => {
      assertEquals(fn, 'email_stopped_addresses')
      asked.push(args.p_emails)
      if (asked.length <= failures) return Promise.resolve({ data: null, error: { message: 'boom' } })
      return Promise.resolve({ data: stopped.filter((e) => args.p_emails.some((a) => a.toLowerCase() === e)), error: null })
    },
  } as any
  return { client, asked }
}
const warnings: string[] = []
const logger = { warn: (m: string) => { warnings.push(m) } }

Deno.test('single and batch ask the same question', async () => {
  const f = fake(['dead@mail.com'])
  assertEquals(await isSuppressed(f.client, 'Dead@Mail.com', logger), true)
  assertEquals(await isSuppressed(f.client, 'fine@mail.com', logger), false)
  assertEquals([...await getSuppressedSet(f.client, ['Dead@Mail.com', 'fine@mail.com'], logger)], ['dead@mail.com'])
})

Deno.test('batch: repeated addresses are asked once, a large audience goes in chunks', async () => {
  const many = Array.from({ length: 1201 }, (_, i) => `m${i}@mail.com`)
  const f = fake(['m0@mail.com', 'm1200@mail.com'])
  const set = await getSuppressedSet(f.client, [...many, 'M0@mail.com'], logger)
  assertEquals([...set].sort(), ['m0@mail.com', 'm1200@mail.com'])
  assertEquals(f.asked.map((a) => a.length), [500, 500, 201])
})

Deno.test('batch: nobody to mail, nothing asked', async () => {
  const f = fake([])
  assertEquals((await getSuppressedSet(f.client, [], logger)).size, 0)
  assertEquals(f.asked.length, 0)
})

Deno.test('one failed answer is asked again', async () => {
  const f = fake(['dead@mail.com'], 1)
  assertEquals(await isSuppressed(f.client, 'dead@mail.com', logger), true)
  assertEquals(f.asked.length, 2)
})

Deno.test('no answer twice: the email goes, and it is said out loud', async () => {
  warnings.length = 0
  assertEquals(await isSuppressed(fake(['dead@mail.com'], 2).client, 'dead@mail.com', logger), false)
  assertEquals(warnings.length, 1)
})
