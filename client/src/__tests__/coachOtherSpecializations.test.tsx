import { describe, it, expect, afterEach, vi } from 'vitest'

// The profile tile's folder imports the Supabase client, which needs env values CI does not have.
vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { render, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import i18n from '@/i18n'
import {
  MAX_OTHER_SPECIALIZATIONS, OTHER_SPECIALIZATION_VALUES, otherSpecializationsList, tidyOtherSpecializations,
  type CoachSpecialization, type OtherSpecialization,
} from '@/lib/coachSpecializations'
import { buildCoachKeyFacts } from '@/lib/keyFacts'
import { buildInitialFormData } from '@/lib/profileEditForm'
import { PUBLIC_PROFILE_FIELDS_LIST } from '@/lib/publicProfileFields'
import { OtherSpecializationsField } from '@/components/profile/OtherSpecializationsField'
import { OtherSpecializationsTile } from '@/components/profile/v2/OtherSpecializationsTile'
import type { Profile } from '@/lib/supabase'
import esEnums from '@/locales/es/enums.json'
import esProfile from '@/locales/es/profile.json'
import esProfileEdit from '@/locales/es/profileEdit.json'

async function spanish() {
  for (const [ns, texts] of Object.entries({ enums: esEnums, profile: esProfile, profileEdit: esProfileEdit })) i18n.addResourceBundle('es', ns, texts, true, true)
  await i18n.changeLanguage('es')
}

afterEach(async () => { await i18n.changeLanguage('en') })

describe('the list that is saved and shown', () => {
  it('keeps known values, in the fixed order, without the main one, two at most', () => {
    expect(tidyOtherSpecializations('head_coach', ['youth_coach', 'goalkeeper_coach'])).toEqual(['goalkeeper_coach', 'youth_coach'])
    expect(tidyOtherSpecializations('youth_coach', ['youth_coach', 'head_coach'])).toEqual(['head_coach'])
    expect(tidyOtherSpecializations('head_coach', ['youth_coach', 'youth_coach'])).toEqual(['youth_coach'])
    expect(tidyOtherSpecializations('head_coach', ['sports_scientist', 'assistant_coach', 'youth_coach'])).toEqual(['assistant_coach', 'youth_coach'])
    expect(tidyOtherSpecializations('head_coach', ['other', 'video_analyst', 7, null])).toEqual([])
    // "Other" as the main one keeps the list.
    expect(tidyOtherSpecializations('other', ['head_coach'])).toEqual(['head_coach'])
  })
  it('is empty with no main one, and for anything that is not a list', () => {
    expect(tidyOtherSpecializations('', ['head_coach'])).toEqual([])
    expect(tidyOtherSpecializations(null, ['head_coach'])).toEqual([])
    expect(tidyOtherSpecializations('head_coach', undefined)).toEqual([])
    expect(tidyOtherSpecializations('head_coach', 'youth_coach')).toEqual([])
  })
  it('never offers "other", and the limit is two', () => {
    expect(OTHER_SPECIALIZATION_VALUES).not.toContain('other')
    expect(MAX_OTHER_SPECIALIZATIONS).toBe(2)
  })
  it('the form starts from the profile, tidy; a profile read before the column existed gives an empty list', () => {
    expect(buildInitialFormData({ role: 'coach', coach_specialization: 'head_coach', coach_other_specializations: ['youth_coach', 'head_coach'] } as unknown as Profile).coach_other_specializations).toEqual(['youth_coach'])
    expect(buildInitialFormData({ role: 'coach', coach_specialization: 'head_coach' } as unknown as Profile).coach_other_specializations).toEqual([])
  })
  it('visitors\' profiles read the column', () => {
    expect(PUBLIC_PROFILE_FIELDS_LIST).toContain('coach_other_specializations')
  })
})

describe('the profile\'s second line', () => {
  const facts = (over: Record<string, unknown>, viewer: 'owner' | 'recruiter' | 'public' = 'public') =>
    buildCoachKeyFacts({ specialization: 'head_coach', categories: null, currentRole: null, currentClubName: null, openToCoach: false, passports: [], age: null, ...over } as unknown as Parameters<typeof buildCoachKeyFacts>[0], { viewer })
      .find((f) => f.id === 'specialization')!
  it('"Also: goalkeepers, youth", for visitors, clubs and the owner, in the fixed order', () => {
    expect(facts({ otherSpecializations: ['youth_coach', 'goalkeeper_coach'] }).detail).toBe('Also: goalkeepers, youth')
    expect(facts({ otherSpecializations: ['youth_coach', 'goalkeeper_coach'] }, 'owner').detail).toBe('Also: goalkeepers, youth')
    expect(facts({ otherSpecializations: ['youth_coach', 'goalkeeper_coach'] }, 'recruiter').detail).toBe('Also: goalkeepers, youth')
    expect(facts({ otherSpecializations: ['strength_conditioning'] }).detail).toBe('Also: strength and conditioning')
  })
  it('in Spanish', async () => {
    await spanish()
    expect(facts({ otherSpecializations: ['goalkeeper_coach', 'youth_coach'] }).detail).toBe('También: arqueros/as, juveniles')
    expect(otherSpecializationsList('other', ['head_coach', 'performance_analyst'])).toBe('entrenador/a principal, análisis de rendimiento')
  })
  it('no line with none, with only the main one repeated, or with no main one', () => {
    expect(facts({}).detail).toBeNull()
    expect(facts({ otherSpecializations: [] }).detail).toBeNull()
    expect(facts({ otherSpecializations: ['head_coach'] }).detail).toBeNull()
    const none = facts({ specialization: null, otherSpecializations: ['youth_coach'] })
    expect(none.missing).toBe(true)
    expect(none.detail).toBeNull()
  })
})

describe('the field in Edit profile', () => {
  function Harness({ main = 'head_coach', start = [] }: { main?: CoachSpecialization | ''; start?: OtherSpecialization[] }) {
    const [value, setValue] = useState<OtherSpecialization[]>(start)
    return (
      <>
        <OtherSpecializationsField main={main} value={value} onChange={setValue} labelClassName="l" helpClassName="h" />
        <span data-testid="saved">{value.join(',')}</span>
      </>
    )
  }
  const pressed = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)

  it('is hidden with no main one', () => {
    render(<Harness main="" start={['youth_coach']} />)
    expect(screen.queryByTestId('other-specializations')).toBeNull()
  })
  it('offers the six that are not the main one, by their short names, as a labelled group with its help', () => {
    render(<Harness />)
    expect(screen.getByRole('group', { name: 'Other specializations' })).toBeTruthy()
    expect(screen.getByText('Up to 2. They show on your profile after the main one.')).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Assistant', 'Goalkeepers', 'Youth', 'Strength and conditioning', 'Performance analysis', 'Sports science'])
    expect(screen.queryByText('Head coach')).toBeNull()
  })
  it('saves in the fixed order, not the order tapped, and a second tap takes one off', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Youth'))
    fireEvent.click(screen.getByText('Goalkeepers'))
    expect(screen.getByTestId('saved').textContent).toBe('goalkeeper_coach,youth_coach')
    fireEvent.click(screen.getByText('Goalkeepers'))
    expect(screen.getByTestId('saved').textContent).toBe('youth_coach')
  })
  it('at two, the rest cannot be picked, stay readable and one line says how to change', () => {
    render(<Harness start={['goalkeeper_coach', 'youth_coach']} />)
    expect(pressed()).toEqual(['Goalkeepers', 'Youth'])
    const rest = screen.getByText('Assistant') as HTMLButtonElement
    expect(rest.disabled).toBe(true)
    expect(rest.className).toContain('text-ink-3')
    expect(rest.className).not.toMatch(/opacity/)
    fireEvent.click(rest)
    expect(screen.getByTestId('saved').textContent).toBe('goalkeeper_coach,youth_coach')
    expect(screen.getByRole('status').textContent).toBe('You picked 2. To change, take one off.')
    expect(screen.queryByText('Up to 2. They show on your profile after the main one.')).toBeNull()
    // Taking one off frees the rest and the help comes back in the same line.
    fireEvent.click(screen.getByText('Youth'))
    expect((screen.getByText('Assistant') as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByRole('status').textContent).toBe('Up to 2. They show on your profile after the main one.')
  })
  it('a stale value (the main one, an unknown one) is not shown as picked', () => {
    render(<OtherSpecializationsField main="youth_coach" value={['youth_coach', 'whatever', 'head_coach']} onChange={() => {}} labelClassName="l" helpClassName="h" />)
    expect(pressed()).toEqual(['Head coach'])
    expect(screen.queryByText('Youth')).toBeNull()
  })
  it('reads in Spanish', async () => {
    await spanish()
    render(<Harness start={['goalkeeper_coach', 'youth_coach']} />)
    expect(screen.getByRole('group', { name: 'Otras especialidades' })).toBeTruthy()
    expect(screen.getByText('Arqueros/as')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Elegiste 2. Para cambiar, quita una.')
  })
})

describe('the tile on the profile', () => {
  it('says only what is new: the others, by their short names, the second one after a comma', () => {
    render(<OtherSpecializationsTile main="head_coach" others={['youth_coach', 'goalkeeper_coach']} />)
    expect(screen.getByTestId('profile-other-specializations').textContent).toBe('Other specializationsGoalkeepers, youth')
  })
  it('one reads in the singular, and two long names stay whole', () => {
    const { rerender } = render(<OtherSpecializationsTile main="head_coach" others={['youth_coach']} />)
    expect(screen.getByTestId('profile-other-specializations').textContent).toBe('Other specializationYouth')
    rerender(<OtherSpecializationsTile main="other" others={['strength_conditioning', 'performance_analyst']} />)
    expect(screen.getByTestId('profile-other-specializations').textContent).toBe('Other specializationsStrength and conditioning, performance analysis')
  })
  it('reads in Spanish', async () => {
    await spanish()
    const { rerender } = render(<OtherSpecializationsTile main="head_coach" others={['goalkeeper_coach', 'youth_coach']} />)
    expect(screen.getByTestId('profile-other-specializations').textContent).toBe('Otras especialidadesArqueros/as, juveniles')
    rerender(<OtherSpecializationsTile main="head_coach" others={['youth_coach']} />)
    expect(screen.getByTestId('profile-other-specializations').textContent).toBe('Otra especialidadJuveniles')
  })
  it('is not there with only a main one, with the main one repeated, with no main one, or before the column exists', () => {
    const { container, rerender } = render(<OtherSpecializationsTile main="head_coach" others={[]} />)
    expect(container.innerHTML).toBe('')
    rerender(<OtherSpecializationsTile main="head_coach" others={['head_coach']} />)
    expect(container.innerHTML).toBe('')
    rerender(<OtherSpecializationsTile main={null} others={['youth_coach']} />)
    expect(container.innerHTML).toBe('')
    rerender(<OtherSpecializationsTile main="head_coach" others={undefined} />)
    expect(container.innerHTML).toBe('')
  })
})
