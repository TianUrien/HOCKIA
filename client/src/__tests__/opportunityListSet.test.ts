import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))

import { idList, listSetPath, parseListSet } from '@/lib/opportunityListSet'
import { goalRows } from '@/lib/memberGoals'

// iPhone check of 1.3.30, fault 22: a count opened the general list, which did
// not show what was counted.
describe('a count opens what it counted', () => {
  it('one opportunity opens directly, several open the list on that set', () => {
    expect(listSetPath('abroad', ['a'])).toBe('/opportunities/a')
    expect(listSetPath('abroad', ['a', 'b'])).toBe('/opportunities?set=abroad')
    expect(listSetPath('matches', ['a', 'b', 'c'])).toBe('/opportunities?set=matches')
  })

  it('falls back to the general list when the server sent no ids', () => {
    expect(listSetPath('home', undefined)).toBe('/opportunities')
    expect(listSetPath('home', null)).toBe('/opportunities')
    expect(listSetPath('home', [])).toBe('/opportunities')
    expect(idList(undefined)).toBeNull()
    expect(idList('a')).toBeNull()
    expect(idList(['a', 3])).toBeNull()
    expect(idList(['a', 'b'])).toEqual(['a', 'b'])
  })

  it('reads only the sets it knows from the address', () => {
    expect(parseListSet('abroad')).toBe('abroad')
    expect(parseListSet('home')).toBe('home')
    expect(parseListSet('matches')).toBe('matches')
    expect(parseListSet('everything')).toBeNull()
    expect(parseListSet(null)).toBeNull()
  })

  it('the goal card rows lead to their own set', () => {
    const rows = goalRows('player', { options: ['play_abroad', 'club_near_me'] }, { roles_abroad: 3, roles_home: 1, position: 'midfielder', abroad_ids: ['a', 'b', 'c'], home_ids: ['h'] }, 'United Kingdom')
    expect(rows.map((r) => r.to)).toEqual(['/opportunities?set=abroad', '/opportunities/h'])
  })

  it('an older server function keeps the rows on the general list', () => {
    const rows = goalRows('player', { options: ['play_abroad', 'club_near_me'] }, { roles_abroad: 3, roles_home: 1, position: 'midfielder' }, 'United Kingdom')
    expect(rows.map((r) => r.to)).toEqual(['/opportunities', '/opportunities'])
  })
})
