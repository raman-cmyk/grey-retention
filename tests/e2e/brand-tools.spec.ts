import { expect, test, type Page } from '@playwright/test'
import { newOwner } from './new-owner'

const card = (page: Page, title: string) =>
  page.getByRole('region', { name: title, exact: true })

test('UI-BRAND-12 the owner sets the tone, undoes a color and adds his own angle', async ({
  page
}) => {
  test.setTimeout(90_000)
  await newOwner(page, { prefix: 'tools', name: 'Brand tools studio' })
  await page.goto('/brand/about')
  const identity = card(page, 'Brand identity')
  await identity.getByRole('button', { name: 'Edit Brand identity' }).click()
  await identity.getByLabel('Brand name', { exact: true }).fill('North Pan')
  await identity.getByRole('button', { name: 'Save brand identity' }).click()
  await expect(identity.getByText(/^Saved\./)).toBeVisible()

  // Tone: one click saves, the same step again takes it back.
  await page.goto('/brand/voice')
  const step = page.getByRole('button', { name: 'Warmth 4 of 5' })
  await step.click()
  await expect(async () => {
    await page.reload()
    await expect(step).toHaveAttribute('aria-pressed', 'true')
  }).toPass({ timeout: 20_000 })
  await step.click()
  await expect(async () => {
    await page.reload()
    await expect(step).toHaveAttribute('aria-pressed', 'false')
  }).toPass({ timeout: 20_000 })

  // Colors: saved, changed, and back with one click.
  await page.goto('/brand/look')
  const look = card(page, 'Logo, colors and fonts')
  const save = async (open: string, color: string) => {
    await look.getByRole('button', { name: open }).click()
    await look
      .getByRole('textbox', { name: 'Color 1', exact: true })
      .fill(color)
    await look.getByRole('button', { name: 'Save colors' }).click()
    await expect(look.getByText(color, { exact: false }).first()).toBeVisible()
    await expect(look.getByText(/^Colors saved/)).toBeVisible()
  }
  await save('Add colors', '#1D3B2F')
  await save('Edit colors', '#C45B3C')
  await look.getByRole('button', { name: 'Undo: colors' }).click()
  await expect(look.getByText('#1D3B2F')).toBeVisible()
  await expect(look.getByText('#C45B3C')).toHaveCount(0)
  await expect(look.getByText('Undone.')).toBeVisible()
  await expect(look.getByText(/^Colors saved/)).toHaveCount(0)

  // An angle in his own words, and Undo takes it back.
  await page.goto('/brand/angles')
  await page.getByRole('button', { name: 'Add your own' }).click()
  await page.getByLabel('Why people buy').fill('Made to last for years')
  await page.getByRole('button', { name: 'Add angle' }).click()
  const angles = card(page, 'Your angles')
  await expect(angles.getByText('Added by the owner.')).toBeVisible()
  await page
    .getByRole('button', { name: 'Undo “Made to last for years”' })
    .click()
  await expect(page.getByText('Added by the owner.')).toHaveCount(0)
})
