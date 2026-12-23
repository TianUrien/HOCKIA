import { test, expect } from './fixtures'

test.describe('@smoke public', () => {
  test('landing loads and shows both primary CTAs', async ({ page }) => {
    await page.goto('/')

    // One door per audience: open opportunities for players, "I run a club" for
    // clubs. They are LINKS, not buttons: people open them in new tabs and
    // crawlers follow them. The count in the first one changes with the data.
    await expect(page.getByRole('link', { name: /^see (\d+ )?opportunities$/i }).first()).toBeVisible({ timeout: 20000 })
    await expect(page.getByRole('link', { name: 'I run a club' })).toBeVisible({ timeout: 20000 })
    await expect(page.getByRole('link', { name: /create (a|your) profile/i }).first()).toBeVisible({ timeout: 20000 })
  })

  test('signup page loads and shows the first-run choices', async ({ page }) => {
    await page.goto('/signup')

    await expect(page.getByRole('heading', { name: /join hockia/i })).toBeVisible({ timeout: 20000 })
    await expect(page.getByRole('button', { name: /continue with apple/i })).toBeVisible({ timeout: 20000 })
    await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible({ timeout: 20000 })
    await expect(page.getByRole('button', { name: /create with email/i })).toBeVisible({ timeout: 20000 })
    await expect(page.getByRole('link', { name: /log in/i })).toBeVisible({ timeout: 20000 })
  })

  test('opportunities page loads (public/indexable)', async ({ page, opportunitiesPage }) => {
    await opportunitiesPage.openOpportunitiesPage()
    await expect(page.getByRole('heading', { level: 1, name: 'Opportunities' })).toBeVisible({ timeout: 20000 })
  })

  test('legacy /brands lands on Community › Brands (public)', async ({ page }) => {
    // Marketplace by need and place (founder 2026-10-25): the hub is Community › Brands.
    await page.goto('/brands')
    await page.waitForURL('**/community/brands', { timeout: 20000 })
  })

  test('community page loads (public)', async ({ page }) => {
    await page.goto('/community')
    await page.waitForLoadState('networkidle')

    // Community page intro (h1 title + description) was removed
    // 2026-05-29 — the page now starts directly with the segmented
    // control. Assert on those tabs as the stable "page rendered"
    // signal. `exact: true` to disambiguate from the ContextSwitcher's
    // "…show all members" button (recruiter view only, but anon view
    // can flip into recruiter mode after auth, so be defensive).
    // 2026-09 redesign: Community is members only — role chips (All · Players ·
    // Coaches · Clubs · Brands · Umpires) replaced the Members | Questions
    // switch; questions are a post kind inside Home.
    const chips = page.getByRole('tablist', { name: 'Member type' })
    await expect(chips.getByRole('tab', { name: 'All', exact: true })).toBeVisible({ timeout: 20000 })
    await expect(chips.getByRole('tab', { name: 'Players', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Questions', exact: true })).toHaveCount(0)
  })

  test('world directory loads (public)', async ({ page }) => {
    await page.goto('/world')

    // World page should show some country or region content
    await expect(
      page.getByRole('heading', { level: 1 })
    ).toBeVisible({ timeout: 20000 })
  })
})
