/**
 * Nationality is required for players (fault 57, founder 2026-12-22): the
 * Home card for players who have none, and the passport question before
 * applying where an EU passport is required. Set-up step 1 is covered in
 * onboardingV2.test.tsx.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type P = { id: string; role?: string | null; nationality_country_id?: number | null; nationality2_country_id?: number | null; [key: string]: unknown }
const h = vi.hoisted(() => ({ profile: null as Record<string, unknown> | null, updates: [] as Record<string, unknown>[], failSave: false, listeners: new Set<() => void>() }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: (patch: Record<string, unknown>) => ({
        eq: async () => {
          if (h.failSave) return { error: { message: 'offline' } }
          h.updates.push(patch)
          h.profile = { ...h.profile, ...patch }
          return { error: null }
        },
      }),
    }),
  },
}))
vi.mock('@/lib/auth', async () => {
  const React = await import('react')
  const state = () => ({ profile: h.profile, refreshProfile: async () => { h.listeners.forEach((l) => l()) } })
  const useAuthStore = Object.assign(
    <T,>(selector: (s: ReturnType<typeof state>) => T): T => {
      const [, bump] = React.useReducer((n: number) => n + 1, 0)
      React.useEffect(() => { h.listeners.add(bump); return () => { h.listeners.delete(bump) } }, [])
      return selector(state())
    },
    { getState: state },
  )
  return { useAuthStore }
})
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
const COUNTRIES = [
  { id: 1, code: 'AR', code_alpha3: 'ARG', name: 'Argentina', common_name: 'Argentina', nationality_name: 'Argentine', region: null, flag_emoji: null },
  { id: 2, code: 'IT', code_alpha3: 'ITA', name: 'Italy', common_name: 'Italy', nationality_name: 'Italian', region: null, flag_emoji: null },
  { id: 3, code: 'AU', code_alpha3: 'AUS', name: 'Australia', common_name: 'Australia', nationality_name: 'Australian', region: null, flag_emoji: null },
]
vi.mock('@/hooks/useCountries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useCountries')>()),
  useCountries: () => ({ countries: COUNTRIES, loading: false, getCountryById: (id: number) => COUNTRIES.find((c) => c.id === id) }),
}))
vi.mock('@/hooks/useBodyScrollLock', () => ({ useBodyScrollLock: () => undefined }))

import type { Vacancy, Profile } from '@/lib/supabase'
import type { Country } from '@/hooks/useCountries'
import { hasNoNationality, nationalityAskDue, nextPassportSlot, snoozeNationalityAsk } from '@/lib/passportOnFile'
import { checkOpportunityEligibility } from '@/lib/opportunityEligibility'
import { useAuthStore } from '@/lib/auth'
import { NationalityCard } from '@/components/home/NationalityCard'
import { usePassportGate } from '@/components/opportunities/usePassportGate'

const player = (over: Partial<P> = {}): P => ({ id: 'p1', role: 'player', gender: 'Women', nationality_country_id: null, nationality2_country_id: null, nationality: '', ...over })
const src = (file: string) => readFileSync(resolve(__dirname, '..', file), 'utf8')

beforeEach(() => {
  h.profile = player(); h.updates = []; h.failSave = false
  localStorage.clear()
})

describe('passports on file', () => {
  it('none, the next one to fill, and when Home asks', () => {
    expect(hasNoNationality(player())).toBe(true)
    expect(hasNoNationality(player({ nationality2_country_id: 2 }))).toBe(false)
    expect(hasNoNationality(null)).toBe(false)
    expect(nextPassportSlot(player())).toBe('first')
    expect(nextPassportSlot(player({ nationality_country_id: 1 }))).toBe('second')
    expect(nextPassportSlot(player({ nationality_country_id: 1, nationality2_country_id: 2 }))).toBeNull()
    expect(nationalityAskDue(player())).toBe(true)
    expect(nationalityAskDue(player({ nationality_country_id: 1 }))).toBe(false)
    // Coaches and umpires give it in set-up; clubs and brands have a country, not a nationality.
    for (const role of ['coach', 'umpire', 'club', 'brand']) expect(nationalityAskDue(player({ role }))).toBe(false)
    snoozeNationalityAsk('p1')
    expect(nationalityAskDue(player())).toBe(false)
    // 14 days later it asks again.
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 15 * 86_400_000)
    expect(nationalityAskDue(player())).toBe(true)
    vi.useRealTimers()
  })
})

describe('Home › nationality card', () => {
  it('asks a player with no nationality, proposes none, and never blocks: "Not now" hides it for 14 days', () => {
    render(<NationalityCard />)
    const card = screen.getByTestId('nationality-ask')
    expect(card.textContent).toContain('What’s your nationality?')
    expect(card.textContent).toContain('Add the passport you have, so you see which opportunities abroad you can apply to.')
    // No guess from location, connection, name or language: two buttons, no "Yes, <country>".
    expect(Array.from(card.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Add nationality', 'Not now'])
    fireEvent.click(screen.getByTestId('nationality-ask-later'))
    expect(screen.queryByTestId('nationality-ask')).toBeNull()
    expect(nationalityAskDue(player())).toBe(false)
    expect(h.updates).toHaveLength(0)
  })

  it('the pick saves the passport and the legacy text together, and the card is gone', async () => {
    render(<NationalityCard />)
    fireEvent.click(screen.getByTestId('nationality-ask-add'))
    expect(screen.getByTestId('country-picker').textContent).toContain('What’s your nationality?')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Italy' })) })
    await waitFor(() => expect(screen.queryByTestId('nationality-ask')).toBeNull())
    expect(h.updates).toEqual([{ nationality_country_id: 2, nationality: 'Italian' }])
  })

  it('a save that fails says so and keeps the card', async () => {
    h.failSave = true
    render(<NationalityCard />)
    fireEvent.click(screen.getByTestId('nationality-ask-add'))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Italy' })) })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByTestId('nationality-ask')).toBeInTheDocument()
  })

  it('not shown to a player who has one, to other roles, or while snoozed', () => {
    for (const p of [player({ nationality_country_id: 1 }), player({ role: 'coach' })]) {
      h.profile = p
      const { unmount } = render(<NationalityCard />)
      expect(screen.queryByTestId('nationality-ask')).toBeNull()
      unmount()
    }
    h.profile = player(); snoozeNationalityAsk('p1')
    render(<NationalityCard />)
    expect(screen.queryByTestId('nationality-ask')).toBeNull()
  })

  it('one card at a time on Home: nationality first, the country card on a later visit', () => {
    const home = src('pages/HomePage.tsx')
    expect(home).toContain('{askNationality ? <NationalityCard /> : <CountryConfirmCard />}')
    // Decided once per visit, so saving the nationality does not bring the country card up at once.
    expect(home).toContain('const [askNationality] = useState(() => nationalityAskDue(useAuthStore.getState().profile))')
  })
})

// The apply surface in small: Send asks first when the gate says so; the real eligibility rule decides the rest.
function ApplySurface({ vacancy, onSend }: { vacancy: Vacancy; onSend: () => void }) {
  const profile = useAuthStore((s) => s.profile) as unknown as Profile
  const gate = usePassportGate(vacancy)
  const eligibility = checkOpportunityEligibility(vacancy, profile, COUNTRIES as unknown as Country[])
  return (
    <div>
      <textarea aria-label="note" defaultValue="I can start in March" />
      {eligibility.eligible
        ? <button type="button" onClick={() => (gate.missing ? gate.ask() : onSend())}>Send</button>
        : <p data-testid="blocked">{eligibility.code}</p>}
      {!eligibility.eligible && gate.canAddAnother && <button type="button" onClick={gate.ask}>Add another passport</button>}
      {gate.sheet}
    </div>
  )
}
const role = (over: Partial<Vacancy> = {}) => ({ id: 'v1', opportunity_type: 'player', gender: 'Women', eu_passport_required: true, ...over } as unknown as Vacancy)
const pick = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })) }) }

describe('applying where an EU passport is required, with no nationality on file', () => {
  it('Send opens the question first and sends nothing; closing it keeps the draft and sends nothing', () => {
    const onSend = vi.fn()
    render(<ApplySurface vacancy={role()} onSend={onSend} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).not.toHaveBeenCalled()
    const sheet = screen.getByTestId('country-picker')
    expect(sheet.textContent).toContain('Which passport do you have?')
    expect(sheet.textContent).toContain('This opportunity asks for an EU passport. Add yours to see if you can apply.')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onSend).not.toHaveBeenCalled()
    expect(h.updates).toHaveLength(0)
    expect(screen.getByLabelText('note')).toHaveValue('I can start in March')
  })

  it('an EU passport: saved, back on the apply surface with what was typed; the member still taps Send', async () => {
    const onSend = vi.fn()
    render(<ApplySurface vacancy={role()} onSend={onSend} />)
    fireEvent.change(screen.getByLabelText('note'), { target: { value: 'Typed before the question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await pick('Italy')
    await waitFor(() => expect(screen.queryByTestId('country-picker')).toBeNull())
    expect(h.updates).toEqual([{ nationality_country_id: 2, nationality: 'Italian' }])
    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByLabelText('note')).toHaveValue('Typed before the question')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it('not an EU passport: saved, the usual callout, and "Add another passport"; Argentine then Italian can apply', async () => {
    const onSend = vi.fn()
    render(<ApplySurface vacancy={role()} onSend={onSend} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await pick('Argentina')
    await waitFor(() => expect(screen.getByTestId('blocked').textContent).toBe('eu_passport'))
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add another passport' }))
    // The same nationality twice is not offered.
    expect(screen.queryByRole('button', { name: 'Argentina' })).toBeNull()
    await pick('Italy')
    await waitFor(() => expect(screen.queryByTestId('blocked')).toBeNull())
    expect(h.updates).toEqual([{ nationality_country_id: 1, nationality: 'Argentine' }, { nationality2_country_id: 2 }])
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it('two non-EU passports: blocked, and nothing more to add', async () => {
    h.profile = player({ nationality_country_id: 1, nationality2_country_id: 3 })
    render(<ApplySurface vacancy={role()} onSend={vi.fn()} />)
    expect(screen.getByTestId('blocked')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add another passport' })).toBeNull()
  })

  it('no EU requirement: never asked, never blocked', () => {
    const onSend = vi.fn()
    render(<ApplySurface vacancy={role({ eu_passport_required: false })} onSend={onSend} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('country-picker')).toBeNull()
  })

  it('every way to apply asks before it sends: the apply sheet (phone, desktop, invitation) and the Hockia AI draft', () => {
    const sheet = src('components/ApplyToOpportunityModal.tsx')
    const submit = sheet.slice(sheet.indexOf('const handleSubmit = async () => {'))
    expect(submit.indexOf('if (passportGate.missing) { passportGate.ask(); return }')).toBeGreaterThan(0)
    expect(submit.indexOf('if (passportGate.missing) { passportGate.ask(); return }')).toBeLessThan(submit.indexOf('setIsSubmitting(true)'))
    expect(sheet.match(/\{passportGate\.sheet\}/g)).toHaveLength(2)
    expect(sheet.match(/\{addPassport\}/g)).toHaveLength(2)
    // The invitation card applies through the same sheet.
    expect(src('features/chat-v2/components/InviteCard.tsx')).toContain('<ApplyToOpportunityModal')
    const ai = src('components/hockiaAi/ApplyFlow.tsx')
    const send = ai.slice(ai.indexOf('const send = async () => {'))
    expect(send.indexOf('if (passportGate.missing) { passportGate.ask(); return }')).toBeLessThan(send.indexOf('submitApplication('))
    expect(ai).toContain('{passportGate.sheet}')
  })
})
