import { expect, test } from '@playwright/test'
import { login } from './accounts'
import { newOwner } from './new-owner'

const shots = process.env.FLOW_SHOTS
test.use({ deviceScaleFactor: shots ? 2 : 1 })

// FLOW-TEMPLATES-001: a super admin makes a flow template; a store sees it.
test('the super admin adds a flow template and a store sees it', async ({
  page,
  browser
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  const shot = async (on: typeof page, name: string) => {
    if (shots) await on.screenshot({ path: `${shots}/${name}.png` })
  }
  await login(page, 'admin')
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Flow templates' })
    .click()
  await expect(
    page.getByRole('link', { name: 'Edit Cart, quick reminder' })
  ).toBeVisible()
  await shot(page, '1-library')
  await page.getByRole('link', { name: 'New template' }).click()
  await page.getByRole('link', { name: /^Left a cart/ }).click()
  await page.getByLabel('Name', { exact: true }).fill('Cart, my own way')
  const first = page.getByRole('region', { name: 'Message 1' })
  await first.getByLabel('Headline').fill('Your pick is waiting')
  await first.getByLabel(/^Goes out after/).fill('3')
  const second = page.getByRole('region', { name: 'Message 2' })
  await second
    .getByLabel(/^Your own email design/)
    .setInputFiles('public/og.png')
  await expect(second.getByRole('img')).toBeVisible()
  await shot(page, '2-edit')
  // Two messages at one time are refused, and nothing typed is lost.
  await second.getByLabel('Counted in').selectOption('hours')
  await second.getByLabel(/^Goes out after/).fill('3')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/has to go out before Email 2/)).toBeVisible()
  await second.getByLabel(/^Goes out after/).fill('30')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/flow-templates\/own-/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cart, my own way' })
  ).toBeVisible()

  try {
    const context = await browser.newContext({
      viewport: page.viewportSize(),
      deviceScaleFactor: shots ? 2 : 1
    })
    const store = await context.newPage()
    await newOwner(store, { prefix: 'flowtpl', name: 'Template studio' })
    await store.goto('/journey?add=all')
    const library = store.getByRole('dialog', { name: 'Add new flow' })
    await library
      .getByRole('group', { name: 'Kind of flow' })
      .getByRole('button', { name: 'Cart', exact: true })
      .click()
    const card = library.getByRole('button', {
      name: 'See template: Cart, my own way'
    })
    await expect(card).toContainText('3 hours')
    await shot(store, '3-store')
    await card.click()
    await expect(library.getByText('Your pick is waiting')).toBeVisible()
    const picture = library.getByRole('img')
    const served = await store.request.get((await picture.getAttribute('src'))!)
    expect(served.headers()['content-type']).toBe('image/webp')
    await context.close()
  } finally {
    page.on('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Delete template' }).click()
    await expect(page).toHaveURL(/\/admin\/flow-templates$/)
  }
  await expect(
    page.getByRole('link', { name: 'Edit Cart, my own way' })
  ).toHaveCount(0)
})
