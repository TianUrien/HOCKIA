import { describe, expect, it } from 'vitest'

// Neutral Latin American Spanish says "aquí" (UX, 2026-12-16).
const files = import.meta.glob('../locales/es/**/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>

describe('Spanish texts', () => {
  it('say "aquí", never "acá"', () => {
    expect(Object.keys(files).length).toBeGreaterThan(10)
    expect(Object.entries(files).filter(([, text]) => /(^|[^\p{L}])acá(?!\p{L})/iu.test(text)).map(([f]) => f)).toEqual([])
  })
})
