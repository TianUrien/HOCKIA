/**
 * Fault 51, design review of PR 924: the coach's linked directory club is read
 * by two hooks under one cache key. They must store the same shape, or a row
 * cached without a country makes a role's place fall back to where the coach
 * lives, the fault this PR fixes. And a failed read is never "no country".
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const read = vi.hoisted(() => ({ result: { data: null as unknown, error: null as unknown }, selects: [] as string[] }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: (cols: string) => {
        read.selects.push(cols)
        return { eq: () => ({ maybeSingle: async () => read.result }) }
      },
    }),
  },
}))
vi.mock('@/lib/auth', () => ({
  useAuthStore: (pick: (s: unknown) => unknown) => pick({ profile: { id: 'coach-1', role: 'coach', full_name: 'Coach', current_club: 'Club Abroad', current_world_club_id: 'wc-1' } }),
}))
vi.mock('@/hooks/useClubCrestColors', () => ({ useClubCrestPalettes: () => new Map(), useWorldClubCrestPalettes: () => new Map() }))

import { useOwnerCrest } from '@/hooks/useOwnerCrest'
import { usePublisherOrganisation } from '@/hooks/usePublisherOrganisation'
import { coachRolePlace } from '@/lib/postRole'

const coach = { id: 'coach-1', role: 'coach', current_world_club_id: 'wc-1', current_club: 'Club Abroad' }
const profile = { ...coach, base_location: 'Buenos Aires, Argentina', base_country_id: 48, nationality_country_id: 2 }
const names: Record<number, string> = { 48: 'Argentina', 185: 'Australia' }
const nameOf = (id: number) => names[id] ?? null

function withClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, wrapper }
}

beforeEach(() => { read.result = { data: null, error: null }; read.selects = [] })

describe('the linked club is read once, in one shape', () => {
  it('a role posted after the invite sheet filled the cache still gets the club country', async () => {
    read.result = { data: { club_name: 'Club Abroad', avatar_url: null, country_id: 185 }, error: null }
    const { wrapper } = withClient()
    // The invite sheet and the applicant review read the club first.
    const org = renderHook(() => usePublisherOrganisation(null), { wrapper })
    await waitFor(() => expect(org.result.current.name).toBe('Club Abroad'))
    // Then the coach posts a role, inside the 10 minute cache window.
    const crest = renderHook(() => useOwnerCrest(coach), { wrapper })
    await waitFor(() => expect(crest.result.current.clubCountryId).toBe(185))
    expect(read.selects).toEqual(['club_name, avatar_url, country_id'])
    // The club's country, and never the coach's city.
    expect(coachRolePlace(profile, nameOf, { forLinkedClub: true, club: { countryId: crest.result.current.clubCountryId } })).toEqual({ city: '', country: 'Australia' })
  })

  it('a failed read is not "no country on file": the place stays empty', async () => {
    read.result = { data: null, error: { message: 'network' } }
    const { client, wrapper } = withClient()
    const crest = renderHook(() => useOwnerCrest(coach), { wrapper })
    await waitFor(() => expect(client.getQueryState(['world-club-crest', 'wc-1'])?.status).toBe('error'))
    expect(crest.result.current.clubCountryId).toBeUndefined()
    expect(coachRolePlace(profile, nameOf, { forLinkedClub: true, club: { countryId: crest.result.current.clubCountryId } })).toEqual({ city: '', country: '' })
  })

  it('a club that was read and has no country falls back to where the coach lives', async () => {
    read.result = { data: { club_name: 'Club Abroad', avatar_url: null, country_id: null }, error: null }
    const { wrapper } = withClient()
    const crest = renderHook(() => useOwnerCrest(coach), { wrapper })
    await waitFor(() => expect(crest.result.current.clubCountryId).toBeNull())
    expect(coachRolePlace(profile, nameOf, { forLinkedClub: true, club: { countryId: null } })).toEqual({ city: 'Buenos Aires', country: 'Argentina' })
  })

  it('no other file reads under this cache key', () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? (f === '__tests__' ? [] : walk(p)) : /\.tsx?$/.test(f) ? [p] : []
    })
    const users = walk(join(process.cwd(), 'src')).filter((p) => readFileSync(p, 'utf8').includes("'world-club-crest'"))
    expect(users.map((p) => p.split('/src/')[1])).toEqual(['hooks/useLinkedWorldClub.ts'])
  })
})
