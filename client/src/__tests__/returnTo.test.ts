import { beforeEach, describe, expect, it } from 'vitest'
import { entryBehind, rememberEntry, stepsBackTo } from '@/lib/returnTo'

const at = (idx: number, path: string) => { window.history.replaceState({ idx }, ''); rememberEntry(path) }

describe('Back to the list the member left', () => {
  beforeEach(() => { for (let i = 0; i < 6; i++) at(i, '') })

  it('pops to the list under the applicants', () => {
    at(0, '/home'); at(1, '/opportunities'); at(2, '/dashboard/opportunities/r1/applicants')
    expect(stepsBackTo('/opportunities')).toBe(-1)
  })

  it('finds it past a review that came back to the applicants as a new entry', () => {
    at(1, '/opportunities'); at(2, '/applicants'); at(3, '/review'); at(4, '/applicants')
    expect(stepsBackTo('/opportunities')).toBe(-3)
  })

  it('has nowhere to pop to when the applicants were opened from a notification', () => {
    at(0, '/activity'); at(1, '/applicants')
    expect(stepsBackTo('/opportunities')).toBeNull()
  })

  it('ignores entries ahead of the current one', () => {
    at(3, '/opportunities'); at(1, '/applicants')
    expect(stepsBackTo('/opportunities')).toBeNull()
  })

  it('knows the screen right behind, and says nothing when there is none', () => {
    at(0, '/inbox/activity'); at(1, '/dashboard/opportunities/r1/applicants')
    expect(entryBehind()).toBe('/inbox/activity')
    at(0, '/messages/c1')
    expect(entryBehind()).toBeNull()
  })
})
