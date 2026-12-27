// Run: deno test --allow-env --allow-read supabase/functions/_shared/email-shell.test.ts
import { assert, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { EMAIL_BUTTON, EMAIL_DARK, EMAIL_LIGHT, emailButton, emailCard, emailHeading, emailSection, emailShell } from './email-shell.ts'

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

Deno.test('email shell: every text reads at 4.5:1 or more, light and dark', () => {
  for (const c of [EMAIL_LIGHT, EMAIL_DARK]) {
    for (const text of [c.ink, c.mut]) for (const back of [c.bg, c.card]) {
      assert(contrast(text, back) >= 4.5, `${text} on ${back}: ${contrast(text, back).toFixed(2)}`)
    }
  }
  assert(contrast('#FFFFFF', EMAIL_BUTTON) >= 4.5)
})

Deno.test('email shell: light without the style block, dark with it, both logos on disk', async () => {
  const html = emailShell({ language: 'es', preview: 'Hola', inner: emailHeading('T', 'L') + emailCard([emailSection('A', '<b>')]) + emailButton('https://x.test', 'Ir'), footer: 'f' })
  assertStringIncludes(html, `bgcolor="${EMAIL_LIGHT.bg}"`)
  assertStringIncludes(html, 'prefers-color-scheme: dark')
  assertStringIncludes(html, '&lt;b&gt;')
  for (const file of html.match(/hockia-lockup-[a-z0-9-]+\.png/g) ?? []) {
    assert((await Deno.stat(new URL(`../../../client/public/brand/email/${file}`, import.meta.url))).isFile)
  }
})
