import { createClient } from '@supabase/supabase-js'
import { test, expect } from '@playwright/test'
import { newOwner } from './new-owner'

/**
 * SHOPIFY-ACCESS: the owner connects the made-up sample store with a key in
 * Settings (lib/providers/shopify/sample-store.ts); no Shopify is called.
 */
const key = {
  shop: 'cedar-lane-sample.myshopify.com',
  clientId: 'a'.repeat(32),
  clientSecret: 'shpss_sample0000000000000000000000'
}

test('SHOPIFY-ACCESS owner connects a sample store, sees which codes work, and disconnects', async ({
  page
}) => {
  const owner = await newOwner(page, { prefix: 'shopify', name: 'Shop studio' })
  const tenant = await owner.from('tenants').select('id').single()
  expect(tenant.error).toBeNull()
  // Only a sample brand gets the sample store (test-only, local stack).
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  expect(
    (
      await service.from('brand_profiles').upsert({
        tenant_id: tenant.data!.id,
        brand_name: 'Shop studio',
        domain: 'cedar-lane.example',
        synthetic: true
      })
    ).error
  ).toBeNull()
  for (const [code, percent] of [
    ['WELCOME10', 10],
    ['SAVE20', 20],
    ['NOTHERE', 10]
  ] as const)
    expect(
      (
        await owner.rpc('add_discount_code', {
          t: tenant.data!.id,
          code,
          percent,
          expires_at: null
        })
      ).error
    ).toBeNull()

  await page.goto('/settings?section=connections')
  const card = page.getByRole('region', { name: 'Shopify', exact: true })
  await expect(card.getByText('Not connected.')).toBeVisible()
  // Signing in waits for Shopify's early access.
  await expect(card.getByRole('link', { name: /Sign in/ })).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)

  const fill = async (over: Partial<typeof key> = {}) => {
    const values = { ...key, ...over }
    await card.getByLabel('Store address', { exact: true }).fill(values.shop)
    await card.getByLabel('Client ID', { exact: true }).fill(values.clientId)
    await card
      .getByLabel('Client secret', { exact: true })
      .fill(values.clientSecret)
    await card.getByRole('button', { name: 'Connect Shopify' }).click()
  }
  // A wrong secret is refused; the address and Client ID stay, the secret goes.
  await fill({ clientSecret: 'shpss_wrong00000000000000000000000' })
  await expect(
    card.getByText(/did not accept this Client ID and secret/)
  ).toBeVisible()
  await expect(card.getByLabel('Store address', { exact: true })).toHaveValue(
    key.shop
  )
  await expect(card.getByLabel('Client secret', { exact: true })).toHaveValue(
    ''
  )

  await fill()
  await expect(card.getByText(/^Shopify connected: /)).toBeVisible()
  await expect(card.getByText(/Client ID ends in aaaa/)).toBeVisible()
  await expect(card.getByText(/Nothing is read from Shopify/)).toBeVisible()
  await card.getByRole('button', { name: 'Check now' }).click()
  await expect(card.getByText(/^Checked\./)).toBeVisible()
  // The secret never reaches the page.
  expect(await page.content()).not.toContain(key.clientSecret)

  // Each code says what the store does with it.
  await page.goto('/settings?section=campaigns')
  const codes = page.getByRole('region', { name: 'Discount codes' })
  const row = (code: string) =>
    codes.getByRole('listitem').filter({ hasText: code })
  await expect(row('WELCOME10')).toContainText('10% off · No end date')
  await expect(row('WELCOME10')).not.toContainText('Shopify')
  await expect(row('SAVE20')).toContainText('15% off in Shopify')
  await expect(row('NOTHERE')).toContainText('Not found in Shopify')

  await page.goto('/settings?section=connections')
  page.once('dialog', (dialog) => dialog.accept())
  await card.getByRole('button', { name: 'Disconnect: Shopify' }).click()
  await expect(card.getByText(/^Shopify disconnected\./)).toBeVisible()
  await expect(card.getByText('Not connected.')).toBeVisible()
  // Nothing the store said about the codes stays.
  await page.goto('/settings?section=campaigns')
  await expect(row('NOTHERE')).toContainText('10% off · No end date')
  await expect(codes.getByText(/Shopify/)).toHaveCount(0)
})
