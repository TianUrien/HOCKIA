import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Founder rule: no decorative dots in pills or titles. Dots that carry
// information stay (unread, category, selected), in other files.
const files = [
  'components/profile/v2/ProfileHero.tsx',
  'components/profile/v2/ClubHero.tsx',
  'components/profile/v2/BrandProfileV2.tsx',
  'components/community/photo/ClubWideCard.tsx',
  'components/community/photo/MemberFullPreview.tsx',
  'components/dashboard/bento/HeroIdentityCard.tsx',
  'components/opportunities/MyApplicationsList.tsx',
  'components/OpportunityCard.tsx',
]
// A round span up to 8 px, in any of the sizes used so far, self-closed.
const DOT = /<span(?=[^>]*\brounded-full\b)(?=[^>]*\b(?:h|size)-(?:1|1\.5|2|\[[4-8]px\])(?=[\s"'`]))[^>]*\/>/

describe('pills are text only', () => {
  it.each(files)('%s has no decorative dot', (file) => {
    const src = readFileSync(resolve(__dirname, '..', file), 'utf8')
    expect(src).not.toMatch(DOT)
  })

  it('the check sees every dot size that was removed', () => {
    for (const cls of ['h-[7px] w-[7px] rounded-full bg-[#b79cff]', 'h-1.5 w-1.5 rounded-full bg-current', 'h-2 w-2 rounded-full']) {
      expect(`<span className="${cls}" aria-hidden="true" />`).toMatch(DOT)
      expect(`<span aria-hidden="true" className={\`${cls}\`} />`).toMatch(DOT)
    }
  })
})
