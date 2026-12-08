import { test, expect } from '@playwright/test'
import { newOwner } from './new-owner'

test('Campaigns calendar opens all three GROS planning paths and a selected day', async ({
  page
}) => {
  await newOwner(page, { prefix: 'campaigns', name: 'Campaign studio' })
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Campaigns', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Campaigns', level: 1 })
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Scheduled campaigns' })
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Draft campaigns' })
  ).toBeVisible()
  for (const [name, field] of [
    ['Plan a month', 'Month'],
    ['Launch a campaign sequence', 'Launch date'],
    ['Pick a campaign', 'Send date']
  ]) {
    await page.getByRole('button', { name, exact: true }).click()
    const dialog = page.getByRole('dialog', { name, exact: true })
    await expect(dialog.getByLabel(field!)).toBeVisible()
    // The select sits inside its label, so its name is "Format" followed by
    // its options' words: match the start.
    const format = dialog.getByRole('combobox', { name: /^Format/ })
    await format.selectOption('SMS')
    await expect(format).toHaveValue('SMS')
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
  }
  const day = page
    .getByRole('button', { name: /^Plan a campaign for/ })
    .and(page.locator('button:not(:disabled)'))
    .first()
  await day.click()
  await expect(
    page
      .getByRole('dialog', { name: 'Pick a campaign' })
      .getByLabel('Send date')
  ).not.toHaveValue('')
  await page.keyboard.press('Escape')
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})
