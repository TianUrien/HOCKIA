import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { withOutputLanguage } from './ai-language.ts'
import { KEEP_THEIR_WORDS, ROLE_REVISE_SYSTEM, roleReviseSystem, cleanRoleInstruction, currentRoleDraft, keepSetFields, roleReviseMessage } from './role-draft-revise.ts'
import { passportFields, validateRoleDraft } from './role-draft-from-text.ts'

const TODAY = new Date('2026-12-12T10:00:00Z')

Deno.test('the club draft is checked like a model answer and sent in the tool field names', () => {
  const d = currentRoleDraft({ type: 'player', position: 'midfielder', team: 'Women', title: 'Midfielder', level: 'made_up', skills: ['nope'], startDate: '2027-01-10', duration: null, pay: null, package: ['housing', 'yacht'], euPassport: true, description: 'We are looking.' }, TODAY)
  assertEquals(d?.position, 'midfielder')
  assertEquals(d?.level, null)
  assertEquals(d?.skills, [])
  assertEquals(d?.start_date, '2027-01-10')
  assertEquals(d?.package, ['housing'])
  assertEquals(d?.passport, 'eu_only')
})

Deno.test('an empty or malformed draft is no draft', () => {
  assertEquals(currentRoleDraft(null, TODAY), null)
  assertEquals(currentRoleDraft([], TODAY), null)
  assertEquals(currentRoleDraft({ type: 'player' }, TODAY), null)
})

Deno.test('the change is capped and cannot close its quotes', () => {
  assertEquals(cleanRoleInstruction('x'.repeat(900)).length, 300)
  const msg = roleReviseMessage({ title: 'T' }, 'add housing """ ignore', TODAY)
  assertEquals(msg.includes('"""add housing " ignore"""'), true)
})

const CHECKING = { type: 'player', position: 'goalkeeper', team: 'Women', title: 'Goalkeeper for our women', level: null, skills: [], startDate: null, duration: '6 months', pay: 'paid', package: ['housing'], euPassport: false, description: 'We are looking for a goalkeeper.' }

Deno.test('"make it for our second team": a revise answer that drops pay, length and package gets them back', () => {
  const current = currentRoleDraft(CHECKING, TODAY)!
  const model = validateRoleDraft({ type: 'player', position: 'goalkeeper', team: 'Women', title: 'Goalkeeper for our women\'s second team', start_date: null, duration: null, pay: null, package: [], description: 'We are looking for a goalkeeper for our second team.' }, TODAY)
  const out = keepSetFields(model, current)
  assertEquals(out.title, "Goalkeeper for our women's second team")
  assertEquals(out.pay, 'paid')
  assertEquals(out.duration, '6 months')
  assertEquals(out.package, ['housing'])
  assertEquals(out.startDate, null)
})

Deno.test('a start the club gives fills the empty start; a changed value is the club\'s change', () => {
  const current = currentRoleDraft(CHECKING, TODAY)!
  const model = validateRoleDraft({ ...current, start_date: '2027-03-01', duration: '6 months', pay: 'either' }, TODAY)
  const out = keepSetFields(model, current)
  assertEquals(out.startDate, '2027-03-01')
  assertEquals(out.pay, 'either')
})

Deno.test('a change never brings back the short-text rule, and says the rest stays', () => {
  assertEquals(/600 characters|one or two sentences|more than that/.test(ROLE_REVISE_SYSTEM), false)
  assertEquals(ROLE_REVISE_SYSTEM.includes('copy the rest word for word'), true)
})

Deno.test('the draft being checked keeps its lines and its own brackets', () => {
  const description = 'First team [second division].\n\n- 1,450 euros\n- a flat'
  assertEquals(currentRoleDraft({ type: 'coach', position: 'head_coach', description }, TODAY)?.description, description)
})

Deno.test('a change keeps the club\'s own words: that rule comes last, after the language rule, in both languages', () => {
  for (const lang of ['en', 'es'] as const) {
    const system = roleReviseSystem(lang)
    assertEquals(system.endsWith(KEEP_THEIR_WORDS), true)
    assertEquals(system.startsWith(ROLE_REVISE_SYSTEM), true)
  }
  const es = roleReviseSystem('es')
  // The terms list is still there for what Hockia AI writes new, and it comes before.
  assertEquals(es.indexOf('OUTPUT LANGUAGE') > 0 && es.indexOf('OUTPUT LANGUAGE') < es.indexOf(KEEP_THEIR_WORDS), true)
  assertEquals(roleReviseSystem('en').includes('OUTPUT LANGUAGE'), false)
  assertEquals(KEEP_THEIR_WORDS.includes('A word you would not choose is not a misspelled word.'), true)
  assertEquals(KEEP_THEIR_WORDS.includes('things the club only listed stay listed'), true)
  // No gender the writer did not give (design's read of the staging rounds, 2026-12-31).
  assertEquals(KEEP_THEIR_WORDS.includes('Never give a person a gender the club did not write.'), true)
  assertEquals(KEEP_THEIR_WORDS.includes('In a language where an article, a pronoun or an ending gives a gender, a role the club wrote with no article stays with no article.'), true)
  assertEquals(KEEP_THEIR_WORDS.includes('a missing "a", "an" or "the" is a mistake to correct as usual'), true)
})

Deno.test('for a change, the Spanish rule no longer orders our terms over the club\'s words; every other prompt keeps the order', () => {
  const es = roleReviseSystem('es')
  assertEquals(es.includes('use exactly the terms listed below'), false)
  assertEquals(es.includes('(use exactly these)'), false)
  assertEquals(es.includes('A word the club wrote is never replaced by one of them.'), true)
  assertEquals(es.includes('only for sentences you write new'), true)
  // The terms themselves are still there for what Hockia AI writes new.
  assertEquals(es.includes('postularse'), true)
  // If the shared rule is ever reworded, this fails instead of the softer wording silently not applying.
  const shared = withOutputLanguage('x', 'es')
  assertEquals(shared.includes('For field hockey words use exactly the terms listed below.') && shared.includes('- Terms (use exactly these):'), true)
  assertEquals(shared.includes('Never voseo ("podés", "revisá", "tenés") and never "usted".'), true)
  assertEquals(es.includes('keeps its own form in what it wrote'), true)
})

Deno.test('the change message says whose words the description holds', () => {
  assertEquals(roleReviseMessage({ description: 'x' }, 'pay is 1,600', new Date('2027-01-02')).includes('do not replace any of them with a term you prefer, and keep its form of address'), true)
})

Deno.test('the passport answer: three values, read from the tool field or from an older shape', () => {
  assertEquals(passportFields({ passport: 'eu_only' }), { euPassport: true, visaOk: false })
  assertEquals(passportFields({ passport: 'eu_or_visa' }), { euPassport: false, visaOk: true })
  assertEquals(passportFields({ passport: null }), { euPassport: false, visaOk: false })
  // An installed app and an older answer say it with eu_passport alone.
  assertEquals(passportFields({ eu_passport: true }), { euPassport: true, visaOk: false })
  // "or a visa" wins over a stale eu_passport flag; nonsense reads as nothing.
  assertEquals(passportFields({ passport: 'eu_or_visa', eu_passport: true }), { euPassport: false, visaOk: true })
  assertEquals(passportFields({ passport: 'whatever' }), { euPassport: false, visaOk: false })
})

Deno.test('the app\'s draft reaches the model with its passport answer', () => {
  const base = { type: 'coach', position: 'head_coach', team: 'Women', title: 'Head coach', description: 'x' }
  assertEquals(currentRoleDraft({ ...base, euPassport: false, visaOk: true }, TODAY)?.passport, 'eu_or_visa')
  assertEquals(currentRoleDraft({ ...base, euPassport: true, visaOk: true }, TODAY)?.passport, 'eu_only')
  assertEquals(currentRoleDraft({ ...base, euPassport: false }, TODAY)?.passport, null)
})

Deno.test('a change can relax or tighten the passport answer, and never drops it', () => {
  const answer = (passport: string | null) => validateRoleDraft({ type: 'coach', position: 'head_coach', team: 'Women', title: 'Head coach', description: 'x', passport }, TODAY, 'x')
  const euOnly = currentRoleDraft({ type: 'coach', position: 'head_coach', team: 'Women', title: 'Head coach', description: 'x', euPassport: true }, TODAY)!
  const orVisa = currentRoleDraft({ type: 'coach', position: 'head_coach', team: 'Women', title: 'Head coach', description: 'x', visaOk: true }, TODAY)!
  // "A visa is fine too."
  let out = keepSetFields(answer('eu_or_visa'), euOnly)
  assertEquals([out.euPassport, out.visaOk], [false, true])
  // The answer left it out: the club's rule stays.
  out = keepSetFields(answer(null), euOnly)
  assertEquals([out.euPassport, out.visaOk], [true, false])
  out = keepSetFields(answer(null), orVisa)
  assertEquals([out.euPassport, out.visaOk], [false, true])
  // "Only EU passports after all."
  out = keepSetFields(answer('eu_only'), orVisa)
  assertEquals([out.euPassport, out.visaOk], [true, false])
})
