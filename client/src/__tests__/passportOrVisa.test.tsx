import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import type { Country } from '@/hooks/useCountries'
import {
  draftFromRow, draftToRow, emptyDraft, hardnessFootnote, passportAnswer, passportAnswerOf, withPassportAnswer,
  type PassportAnswer, type PostRoleDraft,
} from '@/lib/postRole'
import { applyAiDraft, checkSummary, draftToAi, fillEmptyFromAi, type AiRoleDraft } from '@/lib/postRoleAi'
import { rolePackageItems } from '@/lib/opportunityCopy'
import { viewerEuPassport } from '@/lib/opportunityEligibility'
import { permitForVacancy, visaAskNote } from '@/lib/visaAsk'
import type { WorkPermitRow } from '@/lib/workPermits'
import type { Vacancy } from '@/lib/supabase'
import { PassportAnswerField } from '@/components/club/PassportAnswerField'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const country = (id: number, code: string, name: string): Country => ({ id, code, code_alpha3: code, name, common_name: name, nationality_name: name, region: null, flag_emoji: null })
const COUNTRIES = [country(1, 'AR', 'Argentina'), country(2, 'IT', 'Italy'), country(3, 'BE', 'Belgium'), country(4, 'AU', 'Australia')]
const TODAY = new Date('2027-01-10T12:00:00Z')
const permit = (over: Partial<WorkPermitRow>): WorkPermitRow => ({ id: 'p', player_id: 'me', country_id: 3, type: 'visa', valid_from: null, expires_on: '2028-06-30', created_at: '', updated_at: '', ...over })
const draft = (over: Partial<PostRoleDraft> = {}): PostRoleDraft => ({ ...emptyDraft({ baseLocation: 'Ghent', countryName: 'Belgium' }), type: 'coach', position: 'head_coach', gender: 'Women', ...over })
const ai = (over: Partial<AiRoleDraft> = {}): AiRoleDraft => ({ type: 'coach', position: 'head_coach', team: 'Women', title: 'Head coach', level: null, skills: [], startDate: null, duration: null, pay: null, package: [], euPassport: false, description: 'We need a head coach.', ...over })

describe('the passport answer is one of three, kept as two flags that are never both true', () => {
  it('reads and writes each answer', () => {
    const table: [PassportAnswer, boolean, boolean][] = [['any', false, false], ['eu_or_visa', false, true], ['eu_only', true, false]]
    for (const [answer, eu, visa] of table) {
      const d = withPassportAnswer(draft(), answer)
      expect([d.euPassport, d.visaOk]).toEqual([eu, visa])
      expect(passportAnswer(d)).toBe(answer)
      const row = draftToRow(d, 'club-1', 'draft')
      expect([row.eu_passport_required, row.work_visa_ok]).toEqual([eu, visa])
      expect(passportAnswerOf(row)).toBe(answer)
    }
  })
  it('both flags set can never be saved or read: the rule that refuses wins', () => {
    const row = draftToRow(draft({ euPassport: true, visaOk: true }), 'club-1', 'open')
    expect([row.eu_passport_required, row.work_visa_ok]).toEqual([true, false])
    const back = draftFromRow({ id: 'r', club_id: 'club-1', opportunity_type: 'coach', eu_passport_required: true, work_visa_ok: true } as unknown as Vacancy)
    expect([back.euPassport, back.visaOk]).toEqual([true, false])
  })
  it('a row from before the change, or from an installed app, reads as "any" or "EU only"', () => {
    expect(draftFromRow({ id: 'r', club_id: 'c', opportunity_type: 'coach' } as unknown as Vacancy).visaOk).toBe(false)
    expect(passportAnswerOf({ eu_passport_required: true })).toBe('eu_only')
    expect(passportAnswerOf(null)).toBe('any')
  })
  it('editing and posting again keep the answer', () => {
    const saved = draftToRow(withPassportAnswer(draft(), 'eu_or_visa'), 'club-1', 'open')
    expect(passportAnswer(draftFromRow({ ...saved, id: 'r' } as unknown as Vacancy))).toBe('eu_or_visa')
  })
})

describe('what the club reads while checking', () => {
  it('"Who you want" names the answer, and the note does not say everything ranks', () => {
    const d = withPassportAnswer(draft(), 'eu_or_visa')
    const who = checkSummary(d, { fromClub: true, fromLocation: false }).find((s) => s.key === 'who')
    expect(who?.lines).toContain('EU passport or a visa to work')
    expect(hardnessFootnote(d)).toBe('Anyone can apply. We ask them to say which one they have.')
    expect(hardnessFootnote(withPassportAnswer(draft(), 'eu_only'))).toContain('EU passport')
    expect(hardnessFootnote(draft())).not.toContain('which one they have')
  })
  it('the tile on a card', () => {
    expect(rolePackageItems({ compensation: null, benefits: [], eu_passport_required: false, work_visa_ok: true }).map((i) => i.label)).toEqual(['EU passport or visa'])
    expect(rolePackageItems({ compensation: null, benefits: [], eu_passport_required: true, work_visa_ok: false }).map((i) => i.label)).toEqual(['EU passport'])
    expect(rolePackageItems({ compensation: null, benefits: [], eu_passport_required: false }).some((i) => i.key === 'eu-or-visa')).toBe(false)
  })
})

describe('Hockia AI and the answer', () => {
  it('a draft from the club\'s words carries it, and never both', () => {
    expect(passportAnswer(applyAiDraft(draft(), ai({ visaOk: true })))).toBe('eu_or_visa')
    expect(passportAnswer(applyAiDraft(draft(), ai({ euPassport: true, visaOk: true })))).toBe('eu_only')
    // An older server answer has no visaOk.
    expect(passportAnswer(applyAiDraft(draft(), ai()))).toBe('any')
  })
  it('filling the form sets it only while it still says "any"', () => {
    expect(passportAnswer(fillEmptyFromAi(draft(), ai({ visaOk: true })).draft)).toBe('eu_or_visa')
    expect(passportAnswer(fillEmptyFromAi(withPassportAnswer(draft(), 'eu_only'), ai({ visaOk: true })).draft)).toBe('eu_only')
    expect(passportAnswer(fillEmptyFromAi(withPassportAnswer(draft(), 'eu_or_visa'), ai({ euPassport: true })).draft)).toBe('eu_or_visa')
  })
  it('the draft sent for a change says it', () => {
    expect(draftToAi(withPassportAnswer(draft(), 'eu_or_visa')).visaOk).toBe(true)
    expect(draftToAi(withPassportAnswer(draft(), 'eu_only')).visaOk).toBe(false)
  })
})

describe('the applicant: who is asked, and what the note says', () => {
  const asks = { work_visa_ok: true, location_country: 'Belgium' }
  const ARG = { nationality_country_id: 1, nationality2_country_id: null }
  it('knows who holds an EU passport', () => {
    expect(viewerEuPassport(ARG, COUNTRIES)).toBe('other')
    expect(viewerEuPassport({ nationality_country_id: 1, nationality2_country_id: 2 }, COUNTRIES)).toBe('eu')
    expect(viewerEuPassport({ nationality_country_id: null, nationality2_country_id: null }, COUNTRIES)).toBe('unknown')
    expect(viewerEuPassport(null, COUNTRIES)).toBe('unknown')
  })
  it('Argentina only, and no nationality on file: asked to say which one', () => {
    const text = 'This asks for an EU passport or a visa to work in the club’s country. Say in the note which one you have.'
    expect(visaAskNote(asks, ARG, COUNTRIES, [], TODAY)).toBe(text)
    expect(visaAskNote(asks, { nationality_country_id: null }, COUNTRIES, null, TODAY)).toBe(text)
  })
  it('a second passport from the EU, or an opportunity that does not ask: no note', () => {
    expect(visaAskNote(asks, { nationality_country_id: 1, nationality2_country_id: 2 }, COUNTRIES, [], TODAY)).toBeNull()
    expect(visaAskNote({ work_visa_ok: false, location_country: 'Belgium' }, ARG, COUNTRIES, [], TODAY)).toBeNull()
    expect(visaAskNote({ location_country: 'Belgium' }, ARG, COUNTRIES, [], TODAY)).toBeNull()
  })
  it('a valid permit for the same country is named; another country or an expired one is not', () => {
    expect(visaAskNote(asks, ARG, COUNTRIES, [permit({})], TODAY)).toBe('This asks for an EU passport or a visa to work in the club’s country. The club can see this on your profile: Visa, Belgium, until Jun 2028.')
    expect(visaAskNote(asks, ARG, COUNTRIES, [permit({ expires_on: null })], TODAY)).toContain('Visa, Belgium.')
    expect(visaAskNote(asks, ARG, COUNTRIES, [permit({ country_id: 4 })], TODAY)).toContain('Say in the note')
    expect(visaAskNote(asks, ARG, COUNTRIES, [permit({ expires_on: '2026-12-31' })], TODAY)).toContain('Say in the note')
    expect(visaAskNote(asks, ARG, COUNTRIES, [permit({ valid_from: '2027-03-01' })], TODAY)).toContain('Say in the note')
    expect(permitForVacancy({ work_visa_ok: true, location_country: '  belgium ' }, [permit({})], COUNTRIES, TODAY)?.id).toBe('p')
    expect(permitForVacancy({ work_visa_ok: true, location_country: null }, [permit({})], COUNTRIES, TODAY)).toBeNull()
  })
})

describe('the field in the form', () => {
  function Harness() {
    const [value, setValue] = useState<PassportAnswer>('any')
    return <PassportAnswerField label="Passport or visa" value={value} onChange={setValue} />
  }
  it('is one radio group of three, "Any" by default, with a row for each answer and its help', () => {
    render(<Harness />)
    expect(screen.getByRole('radiogroup', { name: 'Passport or visa' })).toBeTruthy()
    const radios = screen.getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((r) => r.checked)).toEqual([true, false, false])
    expect(screen.getByText('No particular passport is needed.')).toBeTruthy()
    expect(screen.getByText('Anyone can apply. We ask them to say which one they have.')).toBeTruthy()
    expect(screen.getByText('Nobody else can apply.')).toBeTruthy()
  })
  it('the whole row picks its answer, and only one is picked', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('EU passport or a visa'))
    expect((screen.getAllByRole('radio') as HTMLInputElement[]).map((r) => r.checked)).toEqual([false, true, false])
    fireEvent.click(screen.getByTestId('post-role-passport-eu_only'))
    expect((screen.getAllByRole('radio') as HTMLInputElement[]).map((r) => r.checked)).toEqual([false, false, true])
    // One group: the browser moves between them with the arrows.
    expect(new Set((screen.getAllByRole('radio') as HTMLInputElement[]).map((r) => r.name)).size).toBe(1)
  })
})

describe('what the club sees: the applicant\'s valid visas under Passport', () => {
  it('shows only permits that are valid today, with country and end date, and nothing when they cannot be read', async () => {
    const { ApplicantPermitRows } = await import('@/components/club/ApplicantPermitRows')
    const sb = (await import('@/lib/supabase')).supabase as unknown as Record<string, unknown>
    const rows = [
      { id: 'a', player_id: 'x', country_id: 3, type: 'visa', valid_from: null, expires_on: '2099-06-30', created_at: '', updated_at: '' },
      { id: 'b', player_id: 'x', country_id: 4, type: 'work_permit', valid_from: null, expires_on: '2001-01-01', created_at: '', updated_at: '' },
    ]
    const chain = (result: unknown) => { const c: Record<string, unknown> = {}; c.select = () => c; c.eq = () => c; c.order = () => Promise.resolve(result); return c }
    sb.from = () => chain({ data: rows, error: null })
    const { unmount } = render(<ApplicantPermitRows playerId="x" />)
    const shown = await screen.findAllByTestId('applicant-permit-row')
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('Visa')
    expect(shown[0].textContent).toContain('until Jun 2099')
    unmount()
    sb.from = () => chain({ data: null, error: { message: 'denied' } })
    render(<ApplicantPermitRows playerId="y" />)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('applicant-permit-row')).toBeNull()
  })
})

describe('a club\'s list: the function that feeds it has no such column', () => {
  it('rows get the answer read from the table; a row that could not be read stays unknown, never a guessed no', async () => {
    const { withVisaAnswers, readVisaAnswers } = await import('@/lib/vacancyVisaAnswer')
    const rows = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }]
    const out = withVisaAnswers(rows, new Map([['a', true], ['b', false]]))
    expect(out).toEqual([{ id: 'a', title: 'A', work_visa_ok: true }, { id: 'b', title: 'B', work_visa_ok: false }, { id: 'c', title: 'C' }])
    expect('work_visa_ok' in out[2]).toBe(false)
    expect(withVisaAnswers(rows, null)).toEqual(rows)

    const sb = (await import('@/lib/supabase')).supabase as unknown as Record<string, unknown>
    let asked: unknown[] = []
    const chain = (result: unknown) => ({ select: (cols: string) => { asked.push(cols); return { in: (_c: string, ids: string[]) => { asked.push(ids); return Promise.resolve(result) } } } })
    sb.from = () => chain({ data: [{ id: 'a', work_visa_ok: true }, { id: 'b', work_visa_ok: null }], error: null })
    expect([...(await readVisaAnswers(['a', 'b']))!]).toEqual([['a', true], ['b', false]])
    // Only the one column: Duplicate copies the row it is given.
    expect(asked[0]).toBe('id, work_visa_ok')
    asked = []
    expect((await readVisaAnswers([]))!.size).toBe(0)
    expect(asked).toEqual([])
    sb.from = () => chain({ data: null, error: { message: 'down' } })
    expect(await readVisaAnswers(['a'])).toBeNull()
    sb.from = () => { throw new Error('offline') }
    expect(await readVisaAnswers(['a'])).toBeNull()
  })
})
