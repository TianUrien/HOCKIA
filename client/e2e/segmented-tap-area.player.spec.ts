import { test, expect } from './fixtures'

/**
 * The shared segmented control keeps its approved look (40 pt pills in a
 * 48 pt track) but every segment takes taps over 44 pt: the tap area reaches
 * 2 pt above and below the pill into the track padding (design rule: tap
 * targets of at least 44 pt). Checked on the player's Opportunities (Open roles,
 * Applied); the phone Inbox has no segments since nav v2.
 */
test.describe('@smoke segmented control tap area', () => {
  test.use({ viewport: { width: 393, height: 852 } })

  test('a tap just above or below a segment lands on it (44 pt tap area)', async ({ page }) => {
    await page.goto('/opportunities')
    const tabs = page.getByRole('tablist').first().getByRole('tab')
    await expect(tabs.first()).toBeVisible({ timeout: 15000 })
    const hits = await tabs.first().evaluate((el) => {
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const at = (y: number) => {
        const hit = document.elementFromPoint(x, y)
        return Boolean(hit && (hit === el || el.contains(hit)))
      }
      const tapArea = parseFloat(getComputedStyle(el, '::after').height)
      return { pill: r.height, above: at(r.top - 1.5), below: at(r.bottom + 1.5), tapArea }
    })
    expect(hits.pill).toBe(40)
    expect(hits.tapArea).toBeGreaterThanOrEqual(44)
    expect(hits.above).toBe(true)
    expect(hits.below).toBe(true)
  })
})
