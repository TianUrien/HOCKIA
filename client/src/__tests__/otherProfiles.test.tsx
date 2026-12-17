import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { setLanguage } from '@/i18n'
import { languageLabel, umpireLevelLabel } from '@/lib/umpireLabels'
import { levelLine } from '@/lib/playerLevel'
import PublicProfileFooterCTA from '@/components/profile/PublicProfileFooterCTA'
import { SectionAnchors } from '@/components/profile/v2/ProfileChrome'
import { PostsPhotosGrid } from '@/components/profile/v2/ProfileSections'
import { FitCard } from '@/components/club/FitCard'
import esEnums from '@/locales/es/enums.json'
import esWorld from '@/locales/es/world.json'
import esRecruiting from '@/locales/es/recruiting.json'

const auth = vi.hoisted(() => ({ user: null as { id: string } | null }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (s: (a: unknown) => unknown) => s(auth) }))

afterEach(async () => { auth.user = null; vi.unstubAllGlobals(); await setLanguage('en') })

const spanish = async () => {
  const catalogs: Record<string, unknown> = { enums: esEnums, world: esWorld, recruiting: esRecruiting }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const ns = Object.keys(catalogs).find((n) => String(url).includes(`/${n}`))
    return new Response(JSON.stringify(ns ? catalogs[ns] : {}), { status: 200 })
  }))
  await setLanguage('es')
}

describe('stored English values on a profile', () => {
  const level = { league: null, selfReported: null, national: { countryName: 'Netherlands', flag: null, level: 'senior', caps: 17 } } as never
  it('read as stored in English', () => {
    expect(umpireLevelLabel(' Learning ')).toBe('Learning')
    expect(umpireLevelLabel('  ')).toBeNull()
    expect(languageLabel('Spanish')).toBe('Spanish')
    expect(levelLine(level)).toBe('Netherlands senior')
  })
  it('read in Spanish, and free text stays as written', async () => {
    await spanish()
    expect(umpireLevelLabel('learning')).toBe('En formación')
    // After "Árbitro/a, " on the cover: the role is not said twice.
    expect(umpireLevelLabel('FIH International Umpire')).toBe('Internacional FIH')
    expect(umpireLevelLabel('State Level 2')).toBe('State Level 2')
    expect(['English', 'Spanish', 'Guaraní'].map(languageLabel)).toEqual(['Inglés', 'Español', 'Guaraní'])
    expect(levelLine(level)).toBe('Países Bajos mayor')
  })
})

describe('a profile opened without an account', () => {
  const cta = (aboveActionBar?: boolean) => render(<MemoryRouter><PublicProfileFooterCTA aboveActionBar={aboveActionBar} /></MemoryRouter>)
  it('ends the sign-up card above the fixed Connect / Message bar', () => {
    cta()
    expect(screen.getByTestId('public-profile-footer-cta').className).toContain('max-lg:pb-[calc(96px+env(safe-area-inset-bottom))]')
    expect(screen.getByRole('link', { name: 'Sign up' }).getAttribute('href')).toBe('/signup')
  })
  it('does not reach up on a page with no bar, and a member never sees it', () => {
    const { unmount } = cta(false)
    expect(screen.getByTestId('public-profile-footer-cta').className).not.toContain('-mt-')
    unmount()
    auth.user = { id: 'u1' }
    cta()
    expect(screen.queryByTestId('public-profile-footer-cta')).toBeNull()
  })
})

it.each([[1, 0], [2, 1], [3, 2], [5, 2]])('%i photos: the last tile of the first row (%i) has the round top right corner', (n, at) => {
  const tiles = Array.from({ length: n }, (_, i) => ({ kind: 'reel' as const, id: String(i), poster: null, at: '', onOpen: () => undefined }))
  render(<PostsPhotosGrid tiles={tiles} />)
  expect(screen.getAllByRole('button').map((b) => b.className.includes('rounded-tr-[14px]'))).toEqual(tiles.map((_, i) => i === at))
})

it('one section needs no chips', () => {
  const { rerender } = render(<SectionAnchors items={[{ id: 'about', label: 'About' }]} />)
  expect(screen.queryByTestId('profile-anchors')).toBeNull()
  rerender(<SectionAnchors items={[{ id: 'squad', label: 'Squad' }, { id: 'about', label: 'About' }]} />)
  expect(screen.getByTestId('profile-anchors')).toBeTruthy()
})

it('the opportunity a fit is for is never cut to one line', () => {
  render(<FitCard state="green" rows={[]} title="Fit for Experienced midfielder for our first team" />)
  expect(screen.getByTestId('fit-card-title').className).not.toMatch(/truncate|line-clamp/)
})
