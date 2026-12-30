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

test('OFFER-CODES-001 GROS makes a discount code in the store, only by the owner’s press', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'codes', name: 'Code studio' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  for (const { error } of [
    await service.from('brand_profiles').upsert({
      tenant_id: tenant.id,
      brand_name: 'Code studio',
      domain: 'cedar-lane.example',
      synthetic: true
    }),
    await owner.rpc('set_max_discount', {
      t: tenant.id,
      percent: 20,
      expected_revision: 0
    })
  ])
    expect(error).toBeNull()
  await page.goto('/settings?section=connections')
  const card = page.getByRole('region', { name: 'Shopify', exact: true })
  await card.getByLabel('Store address', { exact: true }).fill(key.shop)
  await card.getByLabel('Client ID', { exact: true }).fill(key.clientId)
  await card.getByLabel('Client secret', { exact: true }).fill(key.clientSecret)
  const shot = async (name: string) => {
    if (process.env.MODAL_SHOTS)
      await page.screenshot({ path: `${process.env.MODAL_SHOTS}/${name}.png` })
  }
  await card.getByRole('button', { name: 'Connect Shopify' }).click()
  await expect(card.getByText(/^Shopify connected: /)).toBeVisible()
  await shot('settings')

  // The products and GROS's answer are made up here. The code is really made,
  // in the sample store, and really saved.
  const saved = async () =>
    (
      await owner
        .from('discount_codes')
        .select('id,code,percent,expires_at')
        .eq('tenant_id', tenant.id)
    ).data ?? []
  await page.route('**/api/v1/campaign-setups', async (route) =>
    route.request().postDataJSON().op === 'options'
      ? route.fulfill({
          json: {
            options: {
              timezone: 'UTC',
              products: [{ id: 'p', title: 'Field Overshirt' }],
              audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
              offers: (await saved()).map(({ expires_at, ...code }) => ({
                ...code,
                expiresAt: expires_at
              })),
              maxDiscountPercent: 20,
              storeCodes: 'make'
            }
          }
        })
      : route.abort()
  )
  await page.route('**/api/v1/gros/turns/*', (route) =>
    route.fulfill({
      json: {
        id: 'turn',
        chat: 'chat',
        status: 'succeeded',
        progress: '',
        canResume: false,
        body: JSON.stringify({
          format: 'gros-answer-v1',
          source: '',
          blocks: [
            {
              type: 'text',
              text: 'A warm New Year email with 20% off, lovely. Here is the new code. Check it, and make it when it is right.'
            }
          ],
          campaignUi: {
            type: 'email',
            title: 'Happy New Year',
            message: 'Happy New Year! 20% off everything.',
            products: [],
            offer: null,
            new_code: { code: 'NEWYEAR20', percent: 20, last_day: null },
            audience: null,
            date: null,
            time: null,
            format: 'text',
            ask: []
          }
        })
      }
    })
  )
  await page.goto('/plan')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const dialog = page.locator('dialog[open]').last()
  const press = (name: string) =>
    dialog.getByRole('button', { name, exact: true }).click()
  await press('Send an email')
  await dialog
    .getByLabel('Message to GROS')
    .fill('happy new year with 20% off, make a new code for it')
  await press('Send')
  const form = dialog.getByRole('form', { name: 'Make a new code' })
  await expect(form.getByLabel('Code')).toHaveValue('NEWYEAR20')
  await expect(form.getByLabel('Percent off')).toHaveValue('20')
  await shot('new-code')
  expect(await saved()).toEqual([])
  // Above the most he allows: nothing is made.
  await form.getByLabel('Percent off').fill('25')
  await press('Make this code')
  await expect(form.getByRole('alert')).toContainText(
    'The most you allow is 20% off.'
  )
  await shot('over-the-limit')
  // A name the store has already, with another percent.
  await form.getByLabel('Percent off').fill('20')
  await form.getByLabel('Code').fill('WELCOME10')
  await press('Make this code')
  await expect(form.getByRole('alert')).toContainText(
    'Your store already has another code named WELCOME10, for 10% off.'
  )
  expect(await saved()).toEqual([])
  const code = `NEWYEAR20-${tenant.id.slice(0, 4)}`
  await form
    .getByLabel('Code')
    .fill(process.env.MODAL_SHOTS ? 'NEWYEAR20' : code)
  await press('Make this code')
  await expect(dialog.getByText(/20% off · NEWYEAR20/).first()).toBeVisible()
  await expect(dialog.getByText('Who gets it?')).toBeVisible()
  await shot('made')
  expect(await saved()).toMatchObject([{ percent: 20, expires_at: null }])

  // The store has it: nothing is wrong with it in Settings.
  await page.goto('/settings?section=campaigns')
  const row = page
    .getByRole('region', { name: 'Discount codes' })
    .getByRole('listitem')
    .filter({ hasText: 'NEWYEAR20' })
  await expect(row).toContainText('20% off · No end date')
  await expect(row).not.toContainText('Shopify')
})
