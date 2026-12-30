import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { login } from './accounts'
import { newOwner } from './new-owner'
import { emailPicture, labelUpload, localUploads } from './pack-email'

const service = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )

// Other journeys expect no shown pack, also when this one stops halfway.
test.afterEach(async () => {
  const db = service()
  const shown = await db.from('design_packs').select('id').eq('published', true)
  for (const { id } of shown.data ?? [])
    await db.rpc('publish_design_pack', { pack: id, on_show: false })
})

test('PACK-001 the admin makes a pack of emails and an owner chooses it', async ({
  page,
  browser
}) => {
  // Two people in two browsers, slow on the CI's dev server.
  test.setTimeout(90_000)
  const run = randomUUID().slice(0, 8)
  const name = `Soft ${run}`
  const files = [
    await emailPicture(page, `hello-${run}.jpg`, `<h1>Hello ${run}</h1>`),
    await emailPicture(page, `cart-${run}.jpg`, `<h1>Your cart ${run}</h1>`)
  ]

  await login(page, 'admin')
  await localUploads(page)
  await page.goto('/admin/design-packs')
  await page.getByText('New pack', { exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Which brands it suits').fill('Skincare')
  await page.getByRole('button', { name: 'Make the pack' }).click()
  // The new pack opens at once.
  await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible()

  await page.getByLabel('Upload emails').setInputFiles(files)
  await expect(page.getByText('2 added.')).toBeVisible()
  await expect(page.getByText('GROS is reading this email')).toHaveCount(2)
  // Nothing an owner could see yet, so it cannot be shown.
  await page.getByRole('button', { name: 'Show to stores' }).click()
  await expect(page.getByText(/^Add an email first, and wait/)).toBeVisible()

  const types = ['welcome', 'abandoned_cart']
  for (const [i, file] of files.entries())
    await labelUpload(service(), file, {
      industry: 'beauty',
      emailType: types[i]
    })
  await page.reload()
  await expect(page.getByText('GROS is reading this email')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show to stores' }).click()
  await expect(page.getByText('Shown to stores')).toBeVisible()

  const context = await browser.newContext()
  try {
    const shop = await context.newPage()
    const owner = await newOwner(shop, { prefix: 'pack', name: 'Pack shop' })
    await shop.goto('/journey/design')
    // All its emails are on the page itself (PACK-002).
    await expect(shop.getByRole('button', { name: /^Open: / })).toHaveCount(2)
    await shop
      .getByRole('button', { name: /^Open: / })
      .first()
      .click()
    const email = shop.getByRole('dialog')
    await expect(email.getByText('1 of 2')).toBeVisible()
    // The admin's own picture reaches the owner.
    await expect
      .poll(() =>
        email
          .locator('img')
          .evaluate((img) => (img as HTMLImageElement).naturalWidth)
      )
      .toBeGreaterThan(0)
    await email.getByRole('button', { name: 'Next email' }).click()
    await expect(email.getByText('2 of 2')).toBeVisible()
    await email.getByRole('button', { name: 'Close' }).click()
    await shop.getByRole('button', { name: `Use this pack: ${name}` }).click()
    await expect(
      shop.getByText('Flows you build from now on use this pack.')
    ).toBeVisible()
    await expect(
      shop.getByRole('button', { name: `${name} Your pack` })
    ).toBeVisible()
    const saved = await owner
      .from('journey_settings' as never)
      .select('design_pack,design_pack_id')
      .single()
    expect(saved.data).toMatchObject({
      design_pack: null,
      design_pack_id: expect.any(String)
    })

    // Templates stays GROS's own library, whatever pack the store chose.
    await shop.goto('/journey/templates')
    const library = shop.getByRole('dialog', { name: 'Add new flow' })
    await expect(
      library.getByRole('button', { name: /^See template: / }).first()
    ).toBeVisible()
    await expect(library.locator('img, iframe')).toHaveCount(0)
    expect(
      await shop.evaluate(
        () => document.documentElement.scrollWidth > innerWidth
      )
    ).toBe(false)

    // Hidden again: a store that chose it keeps it.
    await page.getByRole('button', { name: 'Hide from stores' }).click()
    await expect(
      page.getByRole('button', { name: 'Show to stores' })
    ).toBeVisible()
    await shop.goto('/journey/design')
    await expect(shop.getByRole('heading', { name: name })).toBeVisible()
  } finally {
    await context.close()
  }
})
