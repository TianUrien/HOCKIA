import { describe, expect, it } from 'vitest'
import { groupOutcomes, summarizeOutcomes } from '@/features/admin/lib/applicationOutcomes'

describe('applicationOutcomes', () => {
  it('puts every enum value in one bucket and keeps the total', () => {
    const rows = [
      { status: 'shortlisted', count: 4 },
      { status: 'maybe', count: 2 },
      { status: 'rejected', count: 5 },
      { status: 'pending', count: 3 },
      { status: 'no_response', count: 10 },
      { status: 'withdrawn', count: 1 },
      { status: 'filled', count: 2 },
      { status: 'offered', count: 1 },
      { status: 'signed', count: 1 },
      { status: 'offer_declined', count: 1 },
    ]
    const b = groupOutcomes(rows)
    const by = Object.fromEntries(b.map((x) => [x.key, x.count]))
    expect(by).toMatchObject({ fit: 4, maybe: 2, not_fit: 5, pending: 3, no_response: 10, withdrawn: 1, filled: 2, offer: 3 })
    expect(b.find((x) => x.key === 'other')).toBeUndefined()
    const s = summarizeOutcomes(b)
    expect(s).toEqual({ total: 30, replied: 14, expired: 10, waiting: 3 })
  })

  it('keeps zero buckets for a stable legend and counts unknown statuses as Other', () => {
    const b = groupOutcomes([{ status: 'some_future_status', count: 2 }])
    expect(b.filter((x) => x.count === 0).length).toBe(8)
    expect(b.find((x) => x.key === 'other')?.count).toBe(2)
    expect(summarizeOutcomes(b).total).toBe(2)
  })
})
