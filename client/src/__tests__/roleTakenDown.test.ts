import { describe, expect, it } from 'vitest'
import { isRoleTakenDownError, roleTakenDownMessage } from '@/lib/roleLifecycle'

describe('reopening a role that Hockia took down', () => {
  it('recognises the database refusal by its hint or its message', () => {
    expect(isRoleTakenDownError({ code: 'P0001', hint: 'opportunity_taken_down', message: 'x' })).toBe(true)
    expect(isRoleTakenDownError({ message: 'This opportunity was removed by Hockia and cannot be reopened' })).toBe(true)
  })

  it('does not mistake other errors for it', () => {
    expect(isRoleTakenDownError({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(isRoleTakenDownError(new Error('network'))).toBe(false)
    expect(isRoleTakenDownError(null)).toBe(false)
  })

  it('gives the publisher a clear line with where to write', () => {
    expect(roleTakenDownMessage()).toBe("This opportunity can't be reopened. Questions? Write to team@inhockia.com")
  })
})
