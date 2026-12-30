import { expect, test } from '@playwright/test'
import { login } from './accounts'
import { newOwner } from './new-owner'

// SEQ-CARDS: a super admin changes a sequence card; every store sees it.
test('the super admin edits a sequence card and a store sees it', async ({
  page,
  browser
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  await login(page, 'admin')
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Sequence cards' })
    .click()
  await expect(page.getByRole('link', { name: /^Edit / })).toHaveCount(34)
  // A run that stopped halfway, such as when the dev server restarts itself,
  // leaves the card changed: put it back, or no retry can pass.
  const changed = page.getByRole('link', { name: 'Edit Teach them' })
  if (await changed.count()) {
    await changed.click()
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Back to the original' }).click()
    await expect(
      page.getByText('The card is back to its original.')
    ).toBeVisible()
    await page.goto('/admin/sequences')
  }
  await page.getByRole('link', { name: 'Edit How-to series' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'How-to series' })
  ).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill('Teach them')
  await page.getByLabel('Card color').selectOption('forest')
  await page
    .getByLabel('Text message (empty shows none)')
    .fill('Your first tip is here')
  await page
    .getByLabel(/^Picture/)
    .first()
    .setInputFiles('public/og.png')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(
    page.getByText('Saved. Every store now sees this Teach them card.')
  ).toBeVisible()
  const picture = page.getByRole('button', {
    name: 'Use each store’s own photos'
  })
  await expect(picture).toBeVisible()

  try {
    const context = await browser.newContext()
    const store = await context.newPage()
    await newOwner(store, { prefix: 'seqcards', name: 'Card studio' })
    await store.goto('/plan')
    const shelf = store.getByRole('region', { name: 'Launch a sequence' })
    await expect(shelf.getByRole('button', { name: 'Restock' })).toContainText(
      'Card studio'
    )
    await shelf.getByRole('searchbox').fill('teach them')
    const card = shelf.getByRole('button', { name: 'Teach them' })
    await expect(card).toContainText('Your first tip is here')
    const shown = await card
      .locator('.is-front .sequence-mail-photo')
      .evaluate((el) => getComputedStyle(el).backgroundImage)
    const address = /url\("([^"]+)"\)/.exec(shown)![1]!
    expect(address).toContain('/api/sequence-cards/picture/')
    const served = await store.request.get(address)
    expect(served.headers()['content-type']).toBe('image/webp')
    await card.click()
    await expect(
      store.getByRole('heading', { name: 'Pick a sequence' })
    ).toBeVisible()
    await context.close()
  } finally {
    page.on('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Back to the original' }).click()
    await expect(
      page.getByText('The card is back to its original.')
    ).toBeVisible()
  }
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
    'How-to series'
  )
})
