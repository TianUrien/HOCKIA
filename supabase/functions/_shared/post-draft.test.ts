import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { cleanNote, NOTE_MAX, POST_DRAFT_SYSTEM, POST_MAX, postDraftSystem, postFactLines, validatePostDraft } from './post-draft.ts'

Deno.test('post-draft: a clean draft is kept as written', () => {
  assertEquals(validatePostDraft({ post: 'We won 3-1 on Saturday. Proud of the team.' }), 'We won 3-1 on Saturday. Proud of the team.')
})

Deno.test('post-draft: contact details, hashtags, age and promises drop the draft', () => {
  assertEquals(validatePostDraft({ post: 'Write to me at me@example.com' }), null)
  assertEquals(validatePostDraft({ post: 'Great game today #hockey' }), null)
  assertEquals(validatePostDraft({ post: 'I am 16 years old and ready.' }), null)
  assertEquals(validatePostDraft({ post: 'A guaranteed win next week.' }), null)
  assertEquals(validatePostDraft({ post: 'Call +44 7700 900123' }), null)
  assertEquals(validatePostDraft({ post: 'Tengo 15 años y juego de defensa.' }, 'es'), null)
})

Deno.test('post-draft: emojis and em dashes are cleaned, not fatal', () => {
  assertEquals(validatePostDraft({ post: 'First game of the season — what a day 🏑🔥' }), 'First game of the season, what a day')
})

Deno.test('post-draft: season ranges are not phone numbers', () => {
  assertEquals(validatePostDraft({ post: 'My 2024-2025 season ended today.' }), 'My 2024-2025 season ended today.')
})

Deno.test('post-draft: empty or missing posts give null', () => {
  assertEquals(validatePostDraft(null), null)
  assertEquals(validatePostDraft({ post: '' }), null)
  assertEquals(validatePostDraft({ post: 42 }), null)
})

Deno.test('post-draft: long drafts are cut at a sentence end', () => {
  const long = `${'We trained hard all week. '.repeat(40)}`
  const out = validatePostDraft({ post: long })!
  assert(out.length <= POST_MAX)
  assert(out.endsWith('.'))
})

Deno.test('post-draft: the note is one line and capped', () => {
  assertEquals(cleanNote('  we   won\n\n today '), 'we won today')
  assertEquals(cleanNote('x'.repeat(NOTE_MAX + 50)).length, NOTE_MAX)
  assertEquals(cleanNote(7), '')
})

Deno.test('post-draft: facts leave empty fields out', () => {
  assertEquals(postFactLines({ role: 'player', name: 'Ana', position: 'defender', current_club: null }), 'Role: player\nFirst name: Ana\nPosition: defender')
  assertEquals(postFactLines({ role: 'club', name: 'Lions HC' }), 'Role: club\nName: Lions HC')
})

Deno.test('post-draft: Spanish prompt swaps only the language line', () => {
  assertEquals(postDraftSystem('en'), POST_DRAFT_SYSTEM)
  const es = postDraftSystem('es')
  assert(es.includes('The language is Spanish'))
  assert(!es.includes('The language is English'))
})

Deno.test('post-draft: the prompt forbids adding what the member did not say, in both languages', () => {
  for (const lang of ['en', 'es'] as const) {
    const sys = postDraftSystem(lang)
    assert(sys.includes('Never add details, opinions, feelings or wishes the member did not say'))
    assert(sys.includes('if they wrote one sentence, the post may be one sentence'))
  }
})
