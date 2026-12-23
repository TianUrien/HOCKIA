import { describe, expect, it, beforeEach, vi } from 'vitest'

// CI has no Supabase keys: useDiscover and PostRole import the client.
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { renderHook } from '@testing-library/react'
import { screenOptionsFor } from '@/lib/hockiaAi'
import { screenField } from '@/hooks/useDiscover'
import { useHockiaAiSheet } from '@/components/hockiaAi/hockiaAiSheetStore'
import { useAiScreen } from '@/components/hockiaAi/useAiScreen'

/** Create with Hockia AI, slice 5: the sheet knows the screen it is opened over (exports 10, 19 to 21). */
describe('screenOptionsFor', () => {
  it('own profile: files, bio, what is missing (export 10), players and coaches only', () => {
    for (const role of ['player', 'coach']) {
      const rows = screenOptionsFor('ownProfile', { role })!
      expect(rows.map((r) => r.label)).toEqual(['Fill my profile from my files', 'Write my bio with me', 'What is missing on my profile?'])
      expect(rows.map((r) => r.action.type)).toEqual(['builder', 'step', 'ask'])
    }
    expect(screenOptionsFor('ownProfile', { role: 'club' })).toBeNull()
    expect(screenOptionsFor('ownProfile', { role: 'brand' })).toBeNull()
  })

  it('applicants: two questions for recruiters, no reply drafting (no such function yet)', () => {
    const rows = screenOptionsFor('applicants', { role: 'club' })!
    expect(rows.map((r) => r.label)).toEqual(['Summarise the applicants to review', 'Who is waiting for my reply?'])
    expect(rows.every((r) => r.eyebrow === 'ASK')).toBe(true)
    expect(screenOptionsFor('applicants', { role: 'coach', coach_recruits_for_team: true })).not.toBeNull()
    expect(screenOptionsFor('applicants', { role: 'player' })).toBeNull()
  })

  it('Home and screens without their own rows keep the role rows', () => {
    expect(screenOptionsFor('home', { role: 'player' })).toBeNull()
    expect(screenOptionsFor(null, { role: 'player' })).toBeNull()
    expect(screenOptionsFor('ownProfile', null)).toBeNull()
  })
})

describe('screenField', () => {
  it('sends the screen kind only when there is one (old servers ignore it)', () => {
    expect(screenField(null)).toEqual({})
    expect(screenField({ kind: 'applicants', label: 'Midfielder' })).toEqual({ screen: 'applicants' })
  })
})

describe('useAiScreen', () => {
  beforeEach(() => { useHockiaAiSheet.setState({ screen: null }) })

  it('declares the screen while mounted and clears it on unmount', () => {
    const { unmount } = renderHook(() => useAiScreen('ownProfile'))
    expect(useHockiaAiSheet.getState().screen).toEqual({ kind: 'ownProfile', label: null })
    unmount()
    expect(useHockiaAiSheet.getState().screen).toBeNull()
  })

  it('null declares nothing; an unmount never clears a newer screen', () => {
    renderHook(() => useAiScreen(null))
    expect(useHockiaAiSheet.getState().screen).toBeNull()
    const first = renderHook(() => useAiScreen('home'))
    renderHook(() => useAiScreen('applicants', 'Midfielder'))
    first.unmount()
    expect(useHockiaAiSheet.getState().screen).toEqual({ kind: 'applicants', label: 'Midfielder' })
  })
})

describe('fillEmptyFromAi (fill only empty fields, design rule 2026-12-12)', () => {
  const ai = {
    type: 'player' as const, position: 'defender', team: 'women', title: 'Left back', level: 'national', skills: ['tackling'],
    startDate: '2027-01-01', duration: 'season', pay: 'paid', package: ['housing'], euPassport: true, description: 'From the club',
  }
  it('fills an empty draft and counts what it set', async () => {
    const { emptyDraft } = await import('@/lib/postRole')
    const { fillEmptyFromAi } = await import('@/lib/postRoleAi')
    const { draft, filled } = fillEmptyFromAi(emptyDraft({ baseLocation: null } as never), ai as never)
    expect(draft.title).toBe('Left back')
    expect(draft.description).toBe('From the club')
    expect(filled).toBeGreaterThan(5)
  })
  it('never overwrites what the member typed or chose', async () => {
    const { emptyDraft } = await import('@/lib/postRole')
    const { fillEmptyFromAi } = await import('@/lib/postRoleAi')
    const base = { ...emptyDraft({ baseLocation: null } as never), title: 'My title', description: 'My words', pay: 'unpaid' as never }
    const { draft } = fillEmptyFromAi(base, ai as never)
    expect(draft.title).toBe('My title')
    expect(draft.description).toBe('My words')
    expect(draft.pay).toBe('unpaid')
  })
  it('counts the member\u2019s own choices it kept, for the toast', async () => {
    const { emptyDraft } = await import('@/lib/postRole')
    const { fillEmptyFromAi, formFillToast } = await import('@/lib/postRoleAi')
    const base = { ...emptyDraft({ baseLocation: null } as never), position: 'forward' as never }
    const { draft, filled, kept } = fillEmptyFromAi(base, ai as never)
    expect(draft.position).toBe('forward')
    expect(kept).toBe(1)
    expect(formFillToast(filled, kept)).toBe(`I filled in ${filled} fields. Check them before you post. Your own choices stay as they were.`)
    expect(formFillToast(1, 0)).toBe('I filled in 1 field. Check it before you post.')
  })
  it('reports nothing when every field it knows is already set', async () => {
    const { emptyDraft } = await import('@/lib/postRole')
    const { fillEmptyFromAi } = await import('@/lib/postRoleAi')
    const first = fillEmptyFromAi(emptyDraft({ baseLocation: null } as never), ai as never).draft
    expect(fillEmptyFromAi(first, ai as never).filled).toBe(0)
  })
})

describe('screenOptionsFor, create screens', () => {
  it('New opportunity leads with filling the form from the member’s words', () => {
    const rows = screenOptionsFor('newOpportunity', { role: 'club' })!
    expect(rows[0].action).toEqual({ type: 'fillForm' })
    expect(rows[0].label).toBe('Fill this in from my words')
  })
})
