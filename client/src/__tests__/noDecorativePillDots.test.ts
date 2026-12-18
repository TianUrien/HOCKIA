import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Founder rule: no decorative dots in pills or titles. Found on the founder's
// iPhone, 18 Dec: the coach's "Recruiting players" pill (ProfileHero badge).
const files = [
  'components/profile/v2/ProfileHero.tsx',
  'components/profile/v2/ClubHero.tsx',
  'components/community/photo/ClubWideCard.tsx',
]

describe('recruiting pills are text only', () => {
  it.each(files)('%s has no decorative dot', (file) => {
    const src = readFileSync(resolve(__dirname, '..', file), 'utf8')
    expect(src).not.toMatch(/<span[^>]*\bh-\[7px\] w-\[7px\][^>]*rounded-full[^>]*\/>/)
  })
})
