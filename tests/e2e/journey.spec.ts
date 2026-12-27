import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { newOwner } from './new-owner'

// A key in Klaviyo's format; the fake adapter connects it to sample data.
const sampleKey = () =>
  `pk_${randomBytes(24).toString('base64url').replace(/[-_]/g, 'x').slice(0, 30)}`

test('FLOW-101 Flows asks for Klaviyo, then shows the journey and both sides of a split', async ({
  page
}) => {
  await newOwner(page, { prefix: 'journey', name: 'Journey studio' })
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Flows', exact: true })
    .click()
  await expect(page).toHaveURL(/\/journey$/)
  await expect(
    page.getByRole('heading', { name: 'Connect Klaviyo first' })
  ).toBeVisible()

  await page.goto('/settings#klaviyo')
  const card = page.getByRole('region', { name: 'Klaviyo', exact: true })
  await card.getByLabel('Private API key', { exact: true }).fill(sampleKey())
  await card.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    card.getByText(/Klaviyo connected with sample data/)
  ).toBeVisible()

  await page.goto('/journey')
  await expect(page.getByText('Sample data, not your store')).toBeVisible()
  await expect(
    page.getByText('Yours in Klaviyo: “Checkout reminder (Jan)”')
  ).toBeVisible()

  await page
    .getByRole('navigation', { name: 'Customer journey' })
    .getByRole('link', { name: /^Bought/ })
    .click()
  await expect(page.getByRole('heading', { name: 'Bought' })).toBeVisible()
  await page.getByRole('link', { name: 'See flow' }).first().click()
  await expect(
    page.getByRole('heading', { name: 'Post purchase v3', level: 1 })
  ).toBeVisible()

  const split = page.getByRole('group', { name: 'Includes Bench mat?' })
  await split.getByRole('link', { name: 'No', exact: true }).click()
  await expect(
    page.frameLocator('iframe').getByRole('heading', {
      name: 'Get more from your gear'
    })
  ).toBeVisible()
  // The other side's own split is gone from this path.
  await expect(
    page.getByRole('group', { name: 'Ordered since this started?' })
  ).toHaveCount(0)

  // Nothing is wider than the screen, on a phone too.
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)

  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await page.getByRole('link', { name: 'Setup', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Signals from your store' })
  ).toBeVisible()
  await expect(page.getByText('Connect your shipping app')).toBeVisible()
})
