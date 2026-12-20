/**
 * Brand faults from the iPhone check of 1.3.30 (37, 40).
 */
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const bar = vi.hoisted(() => ({ set: vi.fn() }))
vi.mock('@/lib/nativeUi', () => ({ setStatusBarForBackground: (bg: string) => { bar.set(bg); return Promise.resolve() } }))
vi.mock('@/lib/afterPaint', () => ({ afterPaint: (fn: () => void) => { fn(); return () => {} } }))

import { useHeroStatusBar, useWhiteScreenOverCover } from '@/components/profile/v2/profileChromeHooks'
import { countriesFromText } from '@/lib/countriesFromText'
import type { Country } from '@/hooks/useCountries'

const c = (id: number, name: string, common: string | null = null): Country => ({ id, code: 'XX', code_alpha3: 'XXX', name, common_name: common, nationality_name: '', region: null, flag_emoji: null })
const COUNTRIES = [c(1, 'Argentina'), c(2, 'Chile'), c(3, 'Spain'), c(4, 'Netherlands'), c(5, 'United States'), c(6, 'United Kingdom'), c(7, 'Germany'), c(8, 'Trinidad and Tobago'), c(9, 'Barbados'), c(10, 'Bosnia and Herzegovina'), c(11, 'Saint Vincent and the Grenadines')]

describe('fault 37: a typed country is a place', () => {
  it('takes one country, any case', async () => {
    expect(await countriesFromText('Argentina', COUNTRIES)).toEqual([1])
    expect(await countriesFromText('  argentina. ', COUNTRIES)).toEqual([1])
  })
  it('takes several, in English or Spanish, with or without accents', async () => {
    expect(await countriesFromText('Argentina y Chile', COUNTRIES)).toEqual([1, 2])
    expect(await countriesFromText('España, Países Bajos and Germany', COUNTRIES)).toEqual([3, 4, 7])
    expect(await countriesFromText('espana', COUNTRIES)).toEqual([3])
    expect(await countriesFromText('the Netherlands', COUNTRIES)).toEqual([4])
    expect(await countriesFromText('en Alemania', COUNTRIES)).toEqual([7])
  })
  it('knows the usual short names', async () => {
    expect(await countriesFromText('USA and UK', COUNTRIES)).toEqual([5, 6])
  })
  it('keeps a name that holds "and" or "y" whole, alone or among others', async () => {
    expect(await countriesFromText('Trinidad and Tobago', COUNTRIES)).toEqual([8])
    expect(await countriesFromText('trinidad y tobago', COUNTRIES)).toEqual([8])
    expect(await countriesFromText('Trinidad & Tobago', COUNTRIES)).toEqual([8])
    expect(await countriesFromText('Trinidad and Tobago and Barbados', COUNTRIES)).toEqual([8, 9])
    expect(await countriesFromText('Argentina, Trinidad y Tobago y Chile', COUNTRIES)).toEqual([1, 8, 2])
    expect(await countriesFromText('Barbados and Bosnia and Herzegovina and Saint Vincent and the Grenadines', COUNTRIES)).toEqual([9, 10, 11])
    expect(await countriesFromText('Argentina & Chile', COUNTRIES)).toEqual([1, 2])
    expect(await countriesFromText('Trinidad and Barbados', COUNTRIES)).toBeNull()
  })
  it('reads a list with a comma before the last "and" or "y"', async () => {
    expect(await countriesFromText('Spain, the Netherlands, and Germany', COUNTRIES)).toEqual([3, 4, 7])
    expect(await countriesFromText('Argentina, Chile, y Trinidad y Tobago', COUNTRIES)).toEqual([1, 2, 8])
    expect(await countriesFromText('Argentina, Chile, & Spain', COUNTRIES)).toEqual([1, 2, 3])
    expect(await countriesFromText('Argentina, and', COUNTRIES)).toBeNull()
  })
  it('names a country once', async () => {
    expect(await countriesFromText('Spain, España', COUNTRIES)).toEqual([3])
  })
  it('gives up when any part is not a country, so Hockia AI is asked', async () => {
    expect(await countriesFromText('players in Argentina', COUNTRIES)).toBeNull()
    expect(await countriesFromText('Argentina and Europe', COUNTRIES)).toBeNull()
    expect(await countriesFromText('everywhere', COUNTRIES)).toBeNull()
    expect(await countriesFromText('', COUNTRIES)).toBeNull()
  })
  it('never reads a nationality as a place', async () => {
    expect(await countriesFromText('Argentine', COUNTRIES)).toBeNull()
    expect(await countriesFromText('Spanish', COUNTRIES)).toBeNull()
  })
})

describe('fault 40: the clock over brand Edit profile', () => {
  beforeEach(() => { bar.set.mockClear() })
  const last = () => bar.set.mock.calls.at(-1)?.[0]

  it('is light over the cover, dark while the white screen is open, light again when it closes', () => {
    const cover = renderHook(() => useHeroStatusBar(false))
    expect(last()).toBe('dark-bg')
    const edit = renderHook(() => useWhiteScreenOverCover())
    expect(last()).toBe('light-bg')
    act(() => { edit.unmount() })
    expect(last()).toBe('dark-bg')
    cover.unmount()
    expect(last()).toBe('light-bg')
  })

  it('stays dark on closing when the profile was scrolled to its white bar', () => {
    renderHook(() => useHeroStatusBar(true))
    const edit = renderHook(() => useWhiteScreenOverCover())
    act(() => { edit.unmount() })
    expect(last()).toBe('light-bg')
  })
})
