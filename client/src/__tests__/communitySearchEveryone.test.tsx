import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { useCommunityFiltersState } from '@/components/community/communityFilters'

// "Search everyone" (iPhone review 2026-12-20): the filters go, the name typed stays.
it('clears the filters and keeps the search', () => {
  const { result } = renderHook(() => useCommunityFiltersState('player', 'Ana'), { wrapper: MemoryRouter })
  act(() => result.current.updateFilter('position', ['forward']))
  act(() => result.current.setSearchQuery('Ana'))
  act(() => result.current.clearFiltersKeepSearch())
  expect(result.current.filters.position).toEqual([])
  expect(result.current.searchQuery).toBe('Ana')
})

// Design's review of PR 889: no ranking banner while there is text, and a role
// tab counts as a filter picked by hand.
it('the page hides the scope banner while searching and offers everyone on a role tab', () => {
  const page = readFileSync(resolve(__dirname, '../pages/CommunityPage.tsx'), 'utf8')
  expect(page).toContain('{searchEmpty && !scopePending && scopedRole && contextTab &&')
  expect(page).toContain("activeTab !== 'all' || filtersState.hasActiveFilters ?")
})
