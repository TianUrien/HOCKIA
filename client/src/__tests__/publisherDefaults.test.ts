import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyDraft, locationIsFromClub, publisherDefaults } from '@/lib/postRole'

const NAMES: Record<number, string> = { 41: 'Spain', 48: 'Argentina', 185: 'Australia' }
const name = (id: number) => NAMES[id]
const notLoaded = () => undefined

describe('where a new role is prefilled from', () => {
  it('a club: its own country and base, as before', () => {
    const d = publisherDefaults({ role: 'club', base_location: 'Santander, Spain', base_country_id: 41, nationality_country_id: 41, current_club: 'ignored' }, name)
    expect(d).toEqual({ baseLocation: 'Santander, Spain', countryName: 'Spain', organizationName: null })
    expect(emptyDraft(d)).toMatchObject({ city: 'Santander', country: 'Spain' })
  })

  it('a coach based in Spain with an Argentine passport posts in Spain (production, 2026-12-21)', () => {
    const d = publisherDefaults({ role: 'coach', base_location: 'Santander, Spain', base_country_id: 41, nationality_country_id: 48, current_club: 'CH Sardinero' }, name)
    expect(d).toEqual({ baseLocation: 'Santander, Spain', countryName: 'Spain', organizationName: 'CH Sardinero' })
    const draft = emptyDraft(d)
    expect(draft).toMatchObject({ city: 'Santander', country: 'Spain', organizationName: 'CH Sardinero' })
    expect(locationIsFromClub(d, draft)).toBe(true)
  })

  it('a coach with no stored base country: the country written in their base, never the passport', () => {
    const d = publisherDefaults({ role: 'coach', base_location: 'Adelaide SA, Australia', base_country_id: null, nationality_country_id: 48 }, name)
    expect(emptyDraft(d)).toMatchObject({ city: 'Adelaide SA', country: 'Australia' })
  })

  it('a coach whose country is not known: nothing is prefilled, so the place has to be picked', () => {
    for (const base_location of ['Santander', '', null]) {
      const d = publisherDefaults({ role: 'coach', base_location, base_country_id: null, nationality_country_id: 48, current_club: 'CH Sardinero' }, name)
      expect(d).toEqual({ baseLocation: null, countryName: null, organizationName: 'CH Sardinero' })
      expect(emptyDraft(d)).toMatchObject({ city: '', country: '' })
    }
  })

  it('before the country list has loaded a coach is never given the passport country', () => {
    const d = publisherDefaults({ role: 'coach', base_location: 'Santander, Spain', base_country_id: 41, nationality_country_id: 48 }, notLoaded)
    expect(d.countryName).toBe('Spain')
    expect(publisherDefaults({ role: 'coach', base_location: 'Santander', base_country_id: 41, nationality_country_id: 48 }, notLoaded).countryName).toBeNull()
  })

  it('no profile yet: empty, and no crash', () => {
    expect(publisherDefaults(null, name)).toEqual({ baseLocation: null, countryName: null, organizationName: null })
    expect(publisherDefaults(undefined, name)).toEqual({ baseLocation: null, countryName: null, organizationName: null })
  })

  it('the posting screen takes its defaults from this rule and no longer reads the passport field', () => {
    const screen = readFileSync(resolve(__dirname, '../components/club/PostRoleScreen.tsx'), 'utf8')
    expect(screen).toContain('publisherDefaults(profile')
    expect(screen).not.toContain('nationality_country_id')
  })
})
