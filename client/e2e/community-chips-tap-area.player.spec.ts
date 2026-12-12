import { test, expect } from './fixtures'

/**
 * Community filter chips are 32 pt high (1 pt border) with a 44 pt tap area:
 * the ::after reaches 7 pt past the padding box above and below. The scroll
 * row used to clip that area to the chip; it now has 6 pt of vertical room on
 * each side, so a tap just above or below a chip lands on it.
 */
test.describe('@smoke community chips tap area', () => {
  test.use({ viewport: { width: 393, height: 852 } })

  test('a tap 5 pt above or below a chip lands on it (44 pt tap area)', async ({ page }) => {
    await page.goto('/community')
    const chip = page.getByRole('tablist').first().getByRole('tab').nth(1)
    await expect(chip).toBeVisible({ timeout: 15000 })
    const hits = await chip.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const at = (y: number) => {
        const hit = document.elementFromPoint(x, y)
        return Boolean(hit && (hit === el || el.contains(hit)))
      }
      return { chip: r.height, tapArea: parseFloat(getComputedStyle(el, '::after').height), above: at(r.top - 5), below: at(r.bottom + 5) }
    })
    expect(hits.chip).toBe(32)
    expect(hits.tapArea).toBeGreaterThanOrEqual(44)
    expect(hits.above).toBe(true)
    expect(hits.below).toBe(true)
  })
})
