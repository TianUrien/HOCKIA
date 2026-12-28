import { test, expect } from '@playwright/test'

/**
 * Fault 81: what a member types in a chat must reach the other person.
 *
 * "Message" on a profile opens a chat that is not in the list yet. On a slow
 * connection the list arrives while the member is already typing; the chat
 * then becomes the real one. Before the fix the typed text was replaced by
 * the real chat's empty draft, and the field lost the focus, so Enter sent
 * nothing. The list is slowed on purpose here: on a fast machine the window
 * is too short to hit.
 */
test.describe('chat: typed text survives the list arriving late', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/rest/v1/**', async (route) => {
      if (/conversation|rpc\//.test(route.request().url())) await new Promise((resolve) => setTimeout(resolve, 2500))
      await route.continue()
    })
    await page.goto('/brands/e2e-test-brand')
    await expect(page.getByRole('heading', { name: /e2e test brand/i })).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: /^message$/i }).locator('visible=true').first().click()
  })

  test('the text and the focus stay, and Enter sends it once', async ({ page }) => {
    const composer = page.getByPlaceholder(/^message$|type a message/i)
    await expect(composer).toBeVisible({ timeout: 20000 })
    const message = `E2E typed early ${Date.now()}`
    await composer.fill(message)

    // The pending chat becomes the real one while the text is in the field.
    await page.waitForURL(/\/messages\/[0-9a-f]{8}-/, { timeout: 30000 })
    await expect(composer).toHaveValue(message)
    await expect(composer).toBeFocused()

    await page.keyboard.press('Enter')
    const bubble = page.getByTestId('chat-message-list').getByText(message)
    await expect(bubble).toBeVisible({ timeout: 20000 })
    await expect(composer).toHaveValue('')
    // Still one bubble after the thread finished loading and realtime echoed it.
    await page.waitForTimeout(4000)
    await expect(bubble).toHaveCount(1)
  })
})
