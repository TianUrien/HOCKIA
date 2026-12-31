import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { fitHasConfirmedMiss, fitOrNull } from '@/lib/clubRecruiting'
import { summaryFacts } from '@/lib/applicantsSummary'
import { FitForRoleCard } from '@/components/profile/ClubViewCards'
import type { Applicant } from '@/hooks/useRoleApplicants'

// What compute_club_fit answers when the person has no role of the
// opportunity's kind: grey, zeros that mean nothing, and the mark.
const NOT_APPLICABLE = { state: 'grey' as const, components: { gender_match: 0, competition_proximity: 0, availability: 0, not_applicable: true } }
const GREY_MISS = { state: 'grey' as const, components: { gender_match: 0, competition_proximity: 0, availability: 0 } }

describe('a fit that does not apply is no fit', () => {
  it('fitOrNull drops it and keeps every other row', () => {
    expect(fitOrNull(NOT_APPLICABLE)).toBeNull()
    expect(fitOrNull(GREY_MISS)).toBe(GREY_MISS)
    expect(fitOrNull(null)).toBeNull()
    expect(fitOrNull(undefined)).toBeNull()
  })

  it('is never a confirmed miss, even with a playing category on the profile', () => {
    expect(fitHasConfirmedMiss(NOT_APPLICABLE.components, 'adult_women')).toBe(false)
    expect(fitHasConfirmedMiss(GREY_MISS.components, 'adult_women')).toBe(true)
  })

  it('Hockia AI is told nothing about category or availability', () => {
    const person = { id: 'p', fullName: 'Sample Person' }
    const base = { applicationId: 'a', appliedAt: new Date().toISOString(), invited: false, person }
    const [na, miss] = summaryFacts([
      { ...base, fit: NOT_APPLICABLE },
      { ...base, applicationId: 'b', fit: GREY_MISS },
    ] as unknown as Applicant[], 14)
    expect(na).toMatchObject({ position: 'n/a', category: null, open: null, level: 'unknown' })
    expect(miss).toMatchObject({ category: false, open: false })
  })

  it('the fit card on a profile is not drawn', () => {
    const role = { id: 'r', title: 'Head coach', gender: 'Women', position: null } as never
    const player = { playing_category: 'adult_women', full_name: 'Sample Person' }
    const na = render(<FitForRoleCard fit={{ ...NOT_APPLICABLE, playerLeagueBanded: false, clubLeagueBanded: false } as never} role={role} player={player} />)
    expect(na.container.innerHTML).toBe('')
  })
})
