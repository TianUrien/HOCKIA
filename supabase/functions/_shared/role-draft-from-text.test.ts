import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { cleanRoleText, englishCountry, cutAtSentence, DESCRIPTION_MAX, LONG_TEXT_RULE, ROLE_DRAFT_SYSTEM, SHORT_TEXT_RULE, TEXT_MAX, validateRoleDraft, validStart } from './role-draft-from-text.ts'

const today = new Date('2026-10-18T10:00:00Z')

Deno.test('a left back sentence keeps only what the club said', () => {
  const d = validateRoleDraft({
    type: 'player', position: 'defender', team: 'Men', title: 'Left back', level: null,
    skills: [], start_date: '2027-01-01', duration: 'Full season', pay: 'paid', package: ['housing'],
    eu_passport: null, description: 'We’re looking for a left back for our men’s 1st team from January.',
  }, today)
  assertEquals(d.type, 'player')
  assertEquals(d.position, 'defender')
  assertEquals(d.team, 'Men')
  assertEquals(d.startDate, '2027-01-01')
  assertEquals(d.pay, 'paid')
  assertEquals(d.package, ['housing'])
  assertEquals(d.level, null)
  assertEquals(d.euPassport, false)
})

Deno.test('unknown values are dropped, never guessed', () => {
  const d = validateRoleDraft({ type: 'player', position: 'striker', team: 'Girls', pay: 'lots', package: ['yacht', 'car', 'car'], duration: '7', skills: ['sweeper_keeper'] }, today)
  assertEquals(d.position, null)
  assertEquals(d.team, null) // no under-18 player roles
  assertEquals(d.pay, null)
  assertEquals(d.package, ['car'])
  assertEquals(d.duration, null)
  assertEquals(d.skills, []) // sweeper keeper only for a goalkeeper
})

Deno.test('a coach role keeps coach teams and drops player-only fields', () => {
  const d = validateRoleDraft({ type: 'coach', position: 'head_coach', team: 'Girls', level: 'elite', skills: ['pressing'] }, today)
  assertEquals(d.position, 'head_coach')
  assertEquals(d.team, 'Girls')
  assertEquals(d.level, null)
  assertEquals(d.skills, [])
})

Deno.test('start dates must be real and within two years', () => {
  assertEquals(validStart('2027-01-01', today), '2027-01-01')
  assertEquals(validStart('2026-01-01', today), null)
  assertEquals(validStart('2029-01-01', today), null)
  assertEquals(validStart('2027-02-30', today), null)
  assertEquals(validStart('January', today), null)
})

Deno.test('descriptions with placeholders are dropped; garbage input is safe', () => {
  assertEquals(validateRoleDraft({ type: 'player', description: 'Training on [days] at our club.' }, today).description, '')
  const d = validateRoleDraft('nonsense', today)
  assertEquals(d.type, 'player')
  assertEquals(d.position, null)
  assertEquals(cleanRoleText('  a   b  '), 'a b')
  assertEquals(cleanRoleText(42), '')
})

Deno.test('a city the club names is drafted with its country; none named stays null', () => {
  const london = validateRoleDraft({ type: 'player', position: 'midfielder', team: 'Women', city: ' London ', country: 'England' }, today)
  assertEquals(london.city, 'London')
  assertEquals(london.country, 'England')
  const none = validateRoleDraft({ type: 'player', position: 'midfielder', team: 'Women' }, today)
  assertEquals(none.city, null)
  assertEquals(none.country, null)
  // A country with no city says nothing the club profile doesn't.
  assertEquals(validateRoleDraft({ type: 'player', city: null, country: 'France' }, today).country, null)
  // Not a place: dropped, never guessed.
  assertEquals(validateRoleDraft({ type: 'player', city: 'https://x.test/<b>', country: 'England' }, today).city, null)
  assertEquals(validateRoleDraft({ type: 'player', city: 42 }, today).city, null)
})

Deno.test('the words are never cut shorter than a description can be', () => {
  assertEquals(TEXT_MAX, DESCRIPTION_MAX)
  assertEquals(cleanRoleText('a'.repeat(1700)).length, 1700)
  assertEquals(cleanRoleText('a'.repeat(5000)).length, 2000)
})

Deno.test('Hockia AI fills an opportunity for clubs and coaches alike, and nobody else', async () => {
  const src = await Deno.readTextFile(new URL('../role-description-draft/index.ts', import.meta.url))
  assertEquals(src.match(/'forbidden'/g)?.length, 1) // one gate for every mode
  assertEquals(src.includes("(p.role !== 'club' && p.role !== 'coach')"), true)
  assertEquals(src.includes("p.role === 'club' ? clean(p.full_name) : ''"), true) // a coach's name is not the club's
})

Deno.test('a list keeps its lines, and only stray space goes', () => {
  assertEquals(cleanRoleText(' We offer:\r\n -  1,000 euros \n- a   flat\n\n\n\nApply  soon '), 'We offer:\n- 1,000 euros\n- a flat\n\nApply soon')
})

Deno.test('a long text is rewritten whole, never summarised', () => {
  // The old line said "under 600 characters" about every text and won over "keep every fact".
  assertEquals(ROLE_DRAFT_SYSTEM.includes(LONG_TEXT_RULE), true)
  assertEquals(ROLE_DRAFT_SYSTEM.includes(SHORT_TEXT_RULE), true)
  assertEquals(ROLE_DRAFT_SYSTEM.match(/600 characters/g)?.length, 1)
})

const about = (description: string, words = '') => validateRoleDraft({ type: 'coach', description }, new Date('2026-12-30T00:00:00Z'), words).description

Deno.test('the description keeps its paragraphs and lists', () => {
  assertEquals(about('We offer:\n- 1,450  euros \n- a flat\n\n\n\nApply soon.'), 'We offer:\n- 1,450 euros\n- a flat\n\nApply soon.')
})

Deno.test('a bracket, TBD or XX empties the description only when the writer did not use it', () => {
  assertEquals(about('First team [second division].', 'Coach for the first team [second division]'), 'First team [second division].')
  assertEquals(about('Pay TBD.', 'pay tbd'), 'Pay TBD.')
  assertEquals(about('Season XX.', 'the XX season'), 'Season XX.')
  assertEquals(about('Pay TBD.', 'Coach for the first team [second division]'), '')
  assertEquals(about('Training on [days].', 'Coach, pay TBD'), '')
})

Deno.test('too long ends on a whole sentence or list item, never mid-word', () => {
  const long = 'We train on Monday. '.repeat(120)
  const cut = about(long)
  assertEquals(cut.length <= DESCRIPTION_MAX && cut.endsWith('Monday.'), true)
  assertEquals(cutAtSentence('- one thing\n- another thing\n- a third thing', 34), '- one thing\n- another thing')
  assertEquals(cutAtSentence('word '.repeat(10).trim(), 23), 'word word word word')
  assertEquals(cutAtSentence('It costs 1.500 euros. Yes.', 26), 'It costs 1.500 euros. Yes.')
  assertEquals(cutAtSentence('x'.repeat(30), 20).length, 20)
})

Deno.test('a country comes out in the English name the form looks up', () => {
  const pairs = [['Bélgica', 'Belgium'], ['Países Bajos', 'Netherlands'], ['España', 'Spain'], ['Alemania', 'Germany'], ['Inglaterra', 'England'], ['Nueva Zelanda', 'New Zealand'],
    ['Turquía', 'Turkey'], ['Holanda', 'Netherlands'], ['Palestina', 'Palestine'], ['República Checa', 'Czech Republic'], ['Trinidad y Tobago', 'Trinidad and Tobago'], ['Congo', 'Congo'], ['Belgium', 'Belgium'], ['Wales', 'Wales'], ['Argentina', 'Argentina'], ['Atlantis', 'Atlantis']]
  for (const [said, wanted] of pairs) assertEquals(englishCountry(said), wanted)
  assertEquals(englishCountry(null), null)
  assertEquals(validateRoleDraft({ type: 'coach', city: 'Gante', country: 'Bélgica' }).country, 'Belgium')
})
