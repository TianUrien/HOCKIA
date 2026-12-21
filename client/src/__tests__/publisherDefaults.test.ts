import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { coachRolePlace, emptyDraft, followClubPlace, locationIsFromClub, publisherDefaults, stepProblem } from '@/lib/postRole'
import { checkSummary } from '@/lib/postRoleAi'
import { setCountryNamesLanguage } from '@/i18n/countryNames'
import enClub from '@/locales/en/club.json'
import esClub from '@/locales/es/club.json'

const NAMES: Record<number, string> = { 41: 'Spain', 48: 'Argentina', 185: 'Australia' }
const name = (id: number) => NAMES[id]
const notLoaded = () => undefined
const SPAIN = 41, ARGENTINA = 48, AUSTRALIA = 185

// The coach from production (2026-12-21): Argentine passport, based in Santander, coaching a Spanish club.
const coach = { role: 'coach', base_location: 'Santander, Spain', base_country_id: SPAIN, nationality_country_id: ARGENTINA, current_club: 'CH Sardinero', current_world_club_id: 'wc1' }
const place = (p: Parameters<typeof coachRolePlace>[0], club: { countryId?: number | null } | null, forLinkedClub = true, names: (id: number) => string | undefined = name) => coachRolePlace(p, names, { forLinkedClub, club })

describe('a club account: unchanged', () => {
  it('its own country and base', () => {
    const d = publisherDefaults({ role: 'club', base_location: 'Santander, Spain', base_country_id: SPAIN, nationality_country_id: SPAIN, current_club: 'ignored' }, name)
    expect(d).toEqual({ baseLocation: 'Santander, Spain', countryName: 'Spain', organizationName: null })
    expect(emptyDraft(d)).toMatchObject({ city: 'Santander', country: 'Spain' })
  })
  it('no profile yet: empty, and no crash', () => {
    expect(publisherDefaults(null, name)).toEqual({ baseLocation: null, countryName: null, organizationName: null })
  })
})

describe('a coach: the role is where the club is, never the passport', () => {
  it('rule 1, linked club in the country where they are based: their city and country', () => {
    expect(place(coach, { countryId: SPAIN })).toEqual({ city: 'Santander', country: 'Spain' })
    const d = publisherDefaults(coach, name, { countryId: SPAIN })
    const draft = emptyDraft(d)
    expect(draft).toMatchObject({ city: 'Santander', country: 'Spain', organizationName: 'CH Sardinero' })
    expect(locationIsFromClub(d, draft)).toBe(true)
    expect(d.fromLocation).toBe(true)
  })

  it('rule 2, linked club in another country: the club country alone, and publishing asks for the city', () => {
    const abroad = { ...coach, base_location: 'Adelaide SA, Australia', base_country_id: AUSTRALIA }
    expect(place(abroad, { countryId: SPAIN })).toEqual({ city: '', country: 'Spain' })
    const d = publisherDefaults(abroad, name, { countryId: SPAIN })
    const draft = emptyDraft(d)
    expect(draft).toMatchObject({ city: '', country: 'Spain' })
    // No "from your location" hint, and the role cannot go out with a country and no city.
    expect(locationIsFromClub(d, draft)).toBe(false)
    // The message names the missing half; with both missing it keeps the general words.
    expect(stepProblem(draft, 2)).toBe('Add the city where the opportunity is.')
    expect(stepProblem({ ...draft, country: '' }, 2)).toBe('Add where the opportunity is.')
    expect(stepProblem({ ...draft, city: 'Sydney', country: '' }, 2)).toBe('Add where the opportunity is.')
    expect(stepProblem({ ...draft, city: 'Sydney' }, 2)).toBeNull()
  })

  it('rule 3, no linked club: base city and country, or neither', () => {
    const free = { ...coach, current_world_club_id: null }
    expect(place(free, null)).toEqual({ city: 'Santander', country: 'Spain' })
    expect(place({ ...free, base_location: 'Santander', base_country_id: null }, null)).toEqual({ city: '', country: '' })
    expect(place({ ...free, base_location: null, base_country_id: SPAIN }, null)).toEqual({ city: '', country: '' })
    // No stored base country: the one written in their base, still not the passport.
    expect(place({ ...free, base_location: 'Adelaide SA, Australia', base_country_id: null }, null)).toEqual({ city: 'Adelaide SA', country: 'Australia' })
  })

  it('rule 4, the passport is never used, not even as a fallback', () => {
    const cases = [
      place(coach, { countryId: SPAIN }), place(coach, { countryId: null }), place(coach, null, false),
      place({ ...coach, base_location: null, base_country_id: null }, { countryId: null }),
      place({ ...coach, base_location: 'Santander', base_country_id: null, current_world_club_id: null }, null),
      place(coach, { countryId: SPAIN }, true, notLoaded),
    ]
    for (const c of cases) expect(c.country).not.toBe('Argentina')
  })

  it('rule 5, a role for another club than the linked one: where they are based', () => {
    const abroad = { ...coach, base_location: 'Adelaide SA, Australia', base_country_id: AUSTRALIA }
    expect(place(abroad, { countryId: SPAIN }, false)).toEqual({ city: 'Adelaide SA', country: 'Australia' })
  })

  it('a linked club with no country on file falls back to where they are based', () => {
    expect(place(coach, { countryId: null })).toEqual({ city: 'Santander', country: 'Spain' })
  })

  it('nothing is shown while the linked club or the country list is still loading', () => {
    expect(place(coach, { countryId: undefined })).toEqual({ city: '', country: '' })
    expect(place({ ...coach, base_location: 'Adelaide SA, Australia', base_country_id: AUSTRALIA }, { countryId: SPAIN }, true, notLoaded)).toEqual({ city: '', country: '' })
  })

  it('a coach with no club name starts from where they are based', () => {
    const d = publisherDefaults({ ...coach, current_club: '  ', base_location: 'Adelaide SA, Australia', base_country_id: AUSTRALIA }, name, { countryId: SPAIN })
    expect(emptyDraft(d)).toMatchObject({ city: 'Adelaide SA', country: 'Australia' })
  })
})

describe('the place follows the club until the coach sets it', () => {
  const AU = { city: '', country: 'Australia' }, BA = { city: 'Buenos Aires', country: 'Argentina' }, EMPTY = { city: '', country: '' }
  it('an empty place is filled, and remembered as ours', () => {
    expect(followClubPlace(EMPTY, null, AU)).toEqual({ write: AU, last: AU })
  })
  it('the place the form was seeded with counts as ours, so naming another club moves it', () => {
    const seeded = followClubPlace(AU, null, AU)
    expect(seeded).toEqual({ write: null, last: AU })
    expect(followClubPlace(AU, seeded.last, BA)).toEqual({ write: BA, last: BA })
    expect(followClubPlace(BA, BA, AU)).toEqual({ write: AU, last: AU })
  })
  it('a place we did not fill in is never replaced', () => {
    const typed = { city: 'Santander', country: 'Spain' }
    expect(followClubPlace(typed, AU, BA)).toEqual({ write: null, last: AU })
    expect(followClubPlace(typed, null, BA)).toEqual({ write: null, last: null })
  })
})

describe('the posting screen', () => {
  const screen = readFileSync(resolve(__dirname, '../components/club/PostRoleScreen.tsx'), 'utf8')
  it('takes its defaults from this rule and never reads the passport field', () => {
    expect(screen).toContain('publisherDefaults(profile')
    expect(screen).toContain('coachRolePlace(profile')
    expect(screen).not.toContain('nationality_country_id')
  })
  it('once the poster picks a place it is theirs', () => {
    expect(screen).toContain('whereTouched.current = true')
    expect(screen).toContain('|| whereTouched.current) return')
  })
  it('a picked city never keeps the country of the place it replaced (A)', () => {
    expect(screen).toContain("country: country?.name ?? ''")
    expect(screen).not.toContain('country?.name ?? d.country')
  })
  it('a country with no city reads as a value, with a line saying the city is missing', () => {
    expect(enClub.postRole.form.cityMissing).toBe('Add the city.')
    expect(esClub.postRole.form.cityMissing).toBe('Falta la ciudad.')
    expect(esClub.postRoleLib.problems.locationCity).toBe('Indica la ciudad de la oportunidad.')
    expect(screen).toContain("cityMissing ? t('postRole.form.cityMissing')")
  })
  it('the country is shown in the viewer language and saved as stored', async () => {
    await setCountryNamesLanguage('es')
    try {
      const where = checkSummary({ ...emptyDraft({ baseLocation: null, countryName: null }), city: 'Santander', country: 'Spain' }, { fromClub: true, fromLocation: true }).find((x) => x.key === 'where')
      expect(where?.lines[0]).toContain('Santander, España')
    } finally { await setCountryNamesLanguage('en') }
    expect(screen).toContain('countryLabel(draft.country)')
    expect(screen).toContain("whereTyped = draft.city ? [draft.city, draft.country]")
  })
  it('the hint under Where says whose place it is (B)', () => {
    expect(enClub.postRole.form.fromLocation).toBe('From your location.')
    expect(esClub.postRole.form.fromLocation).toBe('Tomado de tu ubicación.')
    expect(enClub.postRole.form.fromClub).toBe('From your club profile.')
  })
})
