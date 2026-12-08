import { test, expect } from '@playwright/test'
import { newOwner } from './new-owner'

test('Campaigns offers launch choices, design search and selected-day planning', async ({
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
  await expect(
    page.getByRole('button', { name: 'Plan a month', exact: true })
  ).toHaveCount(0)
  for (const purpose of [
    'Product drop',
    'Restock',
    'Collection launch',
    'Sale or event'
  ]) {
    await page
      .getByRole('region', { name: 'Launch a sequence' })
      .getByRole('button', { name: new RegExp(purpose) })
      .click()
    const dialog = page.getByRole('dialog', {
      name: 'Launch a campaign sequence',
      exact: true
    })
    await expect(dialog.getByLabel('Launch date')).toBeVisible()
    await expect(
      dialog.getByRole('combobox', {
        name: 'What are you launching?',
        exact: true
      })
    ).toHaveValue(purpose)
    await dialog
      .getByRole('combobox', { name: 'Format', exact: true })
      .selectOption('SMS')
    await expect(
      dialog.getByRole('combobox', { name: 'Format', exact: true })
    ).toHaveValue('SMS')
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
  }
  const finder = page.getByRole('region', { name: 'Find a campaign design' })
  await finder
    .getByRole('textbox', { name: 'Search campaign designs' })
    .fill('no-matching-fixture-campaign')
  await finder.getByRole('button', { name: 'Find designs' }).click()
  await expect(finder.getByText(/No matching designs yet/)).toBeVisible()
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
