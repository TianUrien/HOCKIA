// Run: deno test --allow-env --allow-read supabase/functions/_shared/email-change-template.test.ts
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { EMAIL_BUTTON, EMAIL_DARK, EMAIL_LIGHT } from './email-shell.ts'

const file = await Deno.readTextFile(new URL('../../templates/email_change.html', import.meta.url))

/** The few Go template pieces the file uses. */
function render(source: string, v: { es: boolean; email: string; newEmail: string }): string {
  let s = source.replace(/{{-? \/\*[\s\S]*?\*\/ -?}}\s*/g, '').replace(/{{-? \$\w+ := [^}]*}}\s*/g, '')
  const block = /{{ if \$(es|first) }}((?:(?!{{ (?:if|end))[\s\S])*?){{ else }}((?:(?!{{ (?:if|end))[\s\S])*?){{ end }}/
  while (block.test(s)) s = s.replace(block, (_m, k, yes, no) => ((k === 'es' ? v.es : v.email === '') ? yes : no))
  return s.replaceAll('{{ .Email }}', v.email).replaceAll('{{ .NewEmail }}', v.newEmail).replaceAll('{{ .ConfirmationURL }}', 'https://x.test/verify').replaceAll('{{ .SiteURL }}', 'https://x.test').replaceAll('{{ printf "%.12s" .TokenHash }}', 'unique-piece')
}
/** What a person reads: the body, without its tags. */
const text = (html: string) => html.slice(html.indexOf('<body')).split('<').map((p) => p.slice(p.indexOf('>') + 1)).join('').replace(/\s+/g, ' ')
const cases = [
  [false, '', 'Confirm your email', 'news about your account at sofia@email.com.'],
  [true, '', 'Confirma tu email', 'novedades de tu cuenta en sofia@email.com.'],
  [false, 'old@email.com', 'Confirm your new email', 'will change from old@email.com to sofia@email.com. Open the link in both emails to finish.'],
  [true, 'old@email.com', 'Confirma tu nuevo email', 'va a cambiar de old@email.com a sofia@email.com. Abre el enlace en los dos emails para terminar.'],
] as const

Deno.test('email change: a first email and a change, in both languages, with nothing left to fill in', () => {
  for (const [es, email, title, body] of cases) {
    const html = render(file, { es, email, newEmail: 'sofia@email.com' })
    assert(!html.includes('{{'), 'a template piece was not resolved')
    assertStringIncludes(html, `<html lang="${es ? 'es' : 'en'}">`)
    assertStringIncludes(text(html), title)
    assertStringIncludes(text(html), body)
    assertEquals(html.split('href="https://x.test/verify"').length, 2)
    assert(text(html).trimEnd().endsWith('unique-piece'), 'Gmail folds a second email that ends like the first')
    assert(!/\w'\w/.test(text(html)), 'straight apostrophe')
  }
})

Deno.test('email change: the same colours as the shared shell, light and dark, and logos that exist', async () => {
  for (const c of [EMAIL_LIGHT.bg, EMAIL_LIGHT.ink, EMAIL_LIGHT.mut, EMAIL_DARK.bg, EMAIL_DARK.ink, EMAIL_DARK.mut, EMAIL_BUTTON]) assertStringIncludes(file, c)
  assertStringIncludes(file, 'prefers-color-scheme: dark')
  assert(!file.includes('<!--'), 'the auth server removes HTML comments: nothing may depend on one')
  for (const logo of file.match(/brand\/email\/[a-z0-9-]+\.png/g) ?? []) await Deno.stat(new URL(`../../../client/public/${logo}`, import.meta.url))
})
