import { describe, expect, it } from 'vitest'
import { fitText, rowsFor } from '@/lib/longText'

describe('a limited text box', () => {
  it('cuts pasted text at the limit', () => expect(fitText('a'.repeat(23), '', 20)).toBe('a'.repeat(20)))
  it('refuses one more letter when full, and never trades the last ones for it', () => expect(fitText(`b${'a'.repeat(20)}`, 'a'.repeat(20), 20)).toBe('a'.repeat(20)))
  it('a text over a limit that dropped can get shorter, not longer', () => {
    expect(fitText('a'.repeat(29), 'a'.repeat(30), 10)).toBe('a'.repeat(29))
    expect(fitText('a'.repeat(31), 'a'.repeat(30), 10)).toBe('a'.repeat(30))
  })
  it('counts line breaks and long lines', () => {
    expect(rowsFor('', 38, 3, 8)).toBe(3)
    expect(rowsFor(`one\n\n${'a'.repeat(80)}`, 38, 3, 8)).toBe(5)
  })
})
