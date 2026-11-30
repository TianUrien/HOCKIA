import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { allOfHockiaQuery, applicantCriteria, hasApplicantCriteria, shouldScopeToApplicants, wantsAllOfHockia } from './applicant-criteria.ts'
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
