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
  const view = page.getByRole('group', { name: 'Campaign view' })
  await view.getByRole('button', { name: 'List', exact: true }).click()
  await expect(
    view.getByRole('button', { name: 'List', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByRole('region', { name: 'Month calendar' })
  ).toBeHidden()
  await view.getByRole('button', { name: 'Calendar', exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'Month calendar' })
  ).toBeVisible()
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const choices = page.getByRole('group', { name: 'New campaign options' })
  await choices.getByRole('button', { name: 'One message' }).click()
  const composer = page.getByRole('dialog', { name: 'Pick a campaign' })
  await composer.getByRole('button', { name: 'Gift cards' }).click()
  await expect(composer.getByLabel('What do you want to send?')).toHaveValue(
    'Gift cards'
  )
  await page.keyboard.press('Escape')
  await expect(composer).toBeHidden()
  const library = page.getByRole('region', { name: 'Launch a sequence' })
  await library
    .getByRole('searchbox', { name: 'Search sequences' })
    .fill('black friday')
  await expect(
    library.getByRole('button', { name: /Black Friday and Cyber Monday/ })
  ).toBeVisible()
  await library.getByRole('button', { name: 'Popular', exact: true }).click()
  for (const [purpose, anchor] of [
    ['Product drop', 'Drop day'],
    ['Restock', 'Restock day'],
    ['Collection launch', 'Launch day'],
    ['Sale or event', 'Sale starts']
  ]) {
    await library.getByRole('button', { name: new RegExp(purpose) }).click()
    const dialog = page.getByRole('dialog', {
      name: 'Launch a campaign sequence',
      exact: true
    })
    await dialog.getByRole('radio', { name: /Light/ }).click()
    await expect(dialog.getByRole('radio', { name: /Light/ })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    await dialog.getByRole('button', { name: /Continue/ }).click()
    await expect(dialog.getByLabel(anchor, { exact: true })).not.toHaveValue('')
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
