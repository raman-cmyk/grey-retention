import { randomBytes, randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { newOwner } from './new-owner'

// Sample keys in the right shape; one ending in 0000 connects ANOTHER
// brand's sample account (a mismatch fixture).
const key = (suffix: string) =>
  `pk_${randomBytes(24).toString('base64url').replace(/[-_]/g, 'x').slice(0, 26)}${suffix}`

/** Connects (or changes the key) on Settings' Klaviyo card (UI-OLDc). */
async function connectKlaviyo(page: Page, apiKey: string) {
  await page.goto('/settings?section=connections')
  const card = page.getByRole('region', { name: 'Klaviyo', exact: true })
  await expect(card).toBeVisible()
  const editor = card.getByText('Update API key', { exact: true })
  const field = card.getByLabel(/^(New private|Private) API key$/)
  // Wait for the card to show either the closed key editor (connected) or
  // the key field (not connected) before deciding: an instant isVisible()
  // can run before the card is drawn and skip opening the editor.
  await expect(editor.or(field).first()).toBeVisible()
  if (await editor.isVisible()) await editor.click()
  await field.fill(apiKey)
  await card
    .getByRole('button', { name: /^(Connect Klaviyo|Change key|Reconnect)$/ })
    .click()
  await expect(page.getByText(/connected with sample data/)).toBeVisible()
}

test('UIR-021 the brand check warns before AI steps when Klaviyo is another brand', async ({
  page
}) => {
  await newOwner(page, { prefix: 'guard', name: 'Guard studio' })
  const brandName = `Juniper Field ${randomUUID().slice(0, 6)}`
  // UI-BRAND-2: Brand is a main page; the profile is one of its parts.
  await page.goto('/brand?tab=profile')
  const identity = page.getByRole('region', {
    name: 'Brand identity',
    exact: true
  })
  await identity.getByRole('button', { name: 'Edit Brand identity' }).click()
  await identity.getByLabel('Brand name', { exact: true }).fill(brandName)
  await identity
    .getByLabel('Website', { exact: true })
    .fill('juniper-field.example')
  await identity.getByRole('button', { name: 'Save brand identity' }).click()
  await expect(identity.getByText(/^Saved\./)).toBeVisible()

  // The matching sample account: no warning anywhere.
  await connectKlaviyo(page, key('a1b2'))
  await page.goto('/brand')
  await expect(
    page.getByRole('region', { name: 'Your brand', exact: true })
  ).toBeVisible()
  await expect(page.getByText('Is this the right store?')).toHaveCount(0)
  await page.goto('/gros')
  await expect(page.getByRole('note', { name: 'Brand check' })).toHaveCount(0)

  // Another brand's sample account: the Brand page and GROS both warn.
  await connectKlaviyo(page, key('0000'))
  await page.goto('/brand')
  const banner = page.getByRole('region', {
    name: 'Needs you',
    exact: true
  })
  await expect(banner).toContainText('Is this the right store?')
  await expect(banner).toContainText('Northwind Outdoor (sample)')
  await expect(banner).toContainText('northwind-outdoor.example')
  await page.goto('/gros')
  const check = page.getByRole('note', { name: 'Brand check' })
  // Ask GROS (UI-ASK) shows it as a GROS card.
  await expect(check).toContainText('Check your brand')
  await expect(check).toContainText('Check it before GROS answers.')
  await expect(check).toContainText(brandName)
  await check.getByRole('link', { name: 'Open the Brand profile' }).click()
  await expect(page).toHaveURL(/\/brand\?tab=profile#identity$/)

  // Trying the other brand's sample does not move the brand timezone.
  await page.goto('/settings')
  await expect(
    page
      .getByRole('region', { name: 'Timezone' })
      .getByText('Asia/Kathmandu (UTC+05:45)')
  ).toBeVisible()
})
