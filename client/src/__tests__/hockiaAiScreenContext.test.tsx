import { describe, expect, it, beforeEach } from 'vitest'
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
