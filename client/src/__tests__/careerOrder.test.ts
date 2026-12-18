import { describe, expect, it } from 'vitest'
import { sortCareer } from '@/lib/careerOrder'

const e = (id: string, start: string | null, end: string | null, display_order = 0) => ({ id, start_date: start, end_date: end, display_order })

describe('career order', () => {
  it('current first, then past by end date, then undated', () => {
    // Founder's iPhone, 18 Dec: a past entry (Dec 2024 to Dec 2025) sat above the current club (Jan 2023 to now).
    const rows = [
      e('old', '2016-01-01', '2019-01-01'),
      e('recentPast', '2024-12-01', '2025-12-01'),
      e('undated', null, null),
      e('current', '2023-01-01', null),
      e('mid', '2019-01-01', '2022-01-01'),
    ]
    expect(sortCareer(rows).map((r) => r.id)).toEqual(['current', 'recentPast', 'mid', 'old', 'undated'])
  })

  it('two current entries: newest start first; same dates keep the member order', () => {
    const rows = [e('a', '2020-01-01', null), e('b', '2024-01-01', null), e('c', '2018-01-01', '2019-01-01', 1), e('d', '2018-01-01', '2019-01-01', 5)]
    expect(sortCareer(rows).map((r) => r.id)).toEqual(['b', 'a', 'd', 'c'])
  })
})
