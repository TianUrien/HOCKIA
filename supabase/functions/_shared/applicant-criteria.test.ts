import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { allOfHockiaQuery, ANY_POSITION_TITLE, applicantCriteria, openingNameFromTitle, hasApplicantCriteria, outsideSearchQuery, shouldScopeToApplicants, wantsAllOfHockia } from './applicant-criteria.ts'
import { classifyEntityType } from './intent-router.ts'

Deno.test('criteria: international and EU passport', () => {
  assertEquals(applicantCriteria('which available players have played international hockey?'), { international: true, eu: false })
  assertEquals(applicantCriteria('any applicants with an EU passport?'), { international: false, eu: true })
  assertEquals(applicantCriteria('quiénes tienen pasaporte europeo y experiencia internacional'), { international: true, eu: true })
  assert(!hasApplicantCriteria(applicantCriteria('who should I review first?')))
})

Deno.test('scope: people questions from the applicants screen stay on the applicants', () => {
  for (const q of ['which available players have played international hockey?', 'who has an EU passport?', 'best defenders?']) {
    assert(shouldScopeToApplicants({ query: q, entityType: classifyEntityType(q).entity_type }), q)
  }
})

Deno.test('scope: asking for all of Hockia, or about clubs, leaves the applicants', () => {
  for (const q of ['players who played international hockey across all of Hockia', 'clubs in Sydney', 'how do I post an opportunity']) {
    assert(!shouldScopeToApplicants({ query: q, entityType: classifyEntityType(q).entity_type }), q)
  }
  assert(wantsAllOfHockia(allOfHockiaQuery('which players played international hockey?')))
})

Deno.test('router: criteria questions about applicants route to own applicants', () => {
  for (const q of ['which applicants have played international hockey?', 'any applicants with an EU passport?', 'applicants who played for their country']) {
    assertEquals(classifyEntityType(q).entity_type, 'own_applicants', q)
  }
})

Deno.test('outside search keeps the opening need and the criteria, and leaves the applicants', () => {
  const q = outsideSearchQuery({ criteria: { international: true, eu: false }, opportunityType: 'player', gender: 'Women', positionLabel: null })
  assertEquals(q, "available women's players who have played international hockey across all of Hockia")
  assert(wantsAllOfHockia(q))
  assertEquals(
    outsideSearchQuery({ criteria: { international: false, eu: false }, opportunityType: 'player', gender: 'Men', positionLabel: 'Midfielder' }),
    "available men's midfielders across all of Hockia",
  )
})

Deno.test('"any position" openings are named by their title, not the stored position', () => {
  assert(ANY_POSITION_TITLE.test("Women's 1st Team Player - any position"))
  assert(ANY_POSITION_TITLE.test('Jugador/a, cualquier posición'))
  assert(!ANY_POSITION_TITLE.test("Men's first player"))
  assertEquals(openingNameFromTitle("Women's 1st Team Player - any position"), "Women's 1st Team Player")
  assertEquals(openingNameFromTitle('Senior squad (all positions)'), 'Senior squad')
  assertEquals(openingNameFromTitle('Any position'), 'Any position')
})
