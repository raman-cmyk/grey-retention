import { randomBytes } from 'node:crypto'
import { expect, test, type Locator } from '@playwright/test'
import { newOwner } from './new-owner'

// UI-BTN-001: a working button turns a ring inside itself, no words under it.
async function showsRing(button: Locator) {
  await expect(button).toHaveAttribute('aria-busy', 'true')
  expect(
    await button.evaluate((el) => {
      const ring = getComputedStyle(el, '::after')
      const own = getComputedStyle(el)
      return {
        turning: ring.animationName,
        shown: ring.content !== 'none' && own.opacity === '1',
        words: own.webkitTextFillColor
      }
    })
  ).toEqual({
    turning: 'button-working',
    shown: true,
    words: 'rgba(0, 0, 0, 0)'
  })
}

test('Use this template works inside the button and keeps its size', async ({
  page
}) => {
  await newOwner(page, { prefix: 'ring', name: 'Ring studio' })
  // A key in Klaviyo's format; the fake adapter connects it to sample data.
  await page.goto('/settings#klaviyo')
  const card = page.getByRole('region', { name: 'Klaviyo', exact: true })
  await card
    .getByLabel('Private API key', { exact: true })
    .fill(`pk_${randomBytes(15).toString('hex')}`)
  await card.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    card.getByText(/Klaviyo connected with sample data/)
  ).toBeVisible()
  await page.setViewportSize({ width: 1470, height: 775 })
  await page.goto('/journey?days=30&add=checkin')
  const button = page.getByRole('button', { name: 'Use this template' })
  await expect(button).toBeEnabled()
  const before = await button.boundingBox()
  // The answer never comes, so nothing is built and the button keeps working.
  await page.route('**/journey**', async (route) => {
    if (route.request().method() !== 'POST') await route.continue()
  })
  await button.click()
  await showsRing(button)
  expect(await button.boundingBox()).toEqual(before)
  // The word is only there for screen readers (one pixel, clipped).
  const word = await page.getByText('Working…').boundingBox()
  expect(word?.width ?? 0).toBeLessThanOrEqual(1)
})
