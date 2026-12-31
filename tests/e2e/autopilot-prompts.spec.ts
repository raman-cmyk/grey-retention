import { expect, test } from '@playwright/test'
import { login } from './accounts'

const shots = process.env.AUTOPILOT_SHOTS
test.use({ deviceScaleFactor: shots ? 2 : 1 })

// AUTO-PROMPT-001: a super admin writes what Autopilot is told.
test('the super admin adds an industry and a strategy for it', async ({
  page
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  const shot = async (name: string) => {
    if (shots)
      await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true })
  }
  const saved = page.getByText('Saved. Autopilot follows it')
  const remove = async () => {
    await page.getByRole('button', { name: 'Delete prompt' }).click()
    await expect(page).toHaveURL(/\/admin\/autopilot$/)
  }
  page.on('dialog', (dialog) => void dialog.accept())
  await login(page, 'admin')
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Autopilot' })
    .click()
  await expect(page.getByRole('link', { name: 'Edit Skincare' })).toBeVisible()
  await shot('1-autopilot')

  await page.getByRole('link', { name: 'New industry' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Coffee roasters')
  await page
    .getByLabel('What Autopilot is told about these stores')
    .fill('People buy coffee again every few weeks. Write in the morning.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Write at least one word/)).toBeVisible()
  // What was typed is still there.
  await page.getByLabel(/^Words for what/).fill('coffee, espresso')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/autopilot\/own-/)
  const industry = page.url()

  await page.goto('/admin/autopilot/new?kind=strategy')
  await page.getByLabel('Name', { exact: true }).fill('Fresh roast')
  await page.getByLabel('When to use it').fill('A new roast is in the store.')
  await page
    .getByLabel('What Autopilot does then')
    .fill('Say which roast it is and what it tastes like.')
  await page.getByLabel('Only some industries').check()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Choose at least one industry/)).toBeVisible()
  await page.getByLabel('Coffee roasters').check()
  await shot('2-strategy')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/autopilot\/own-/)
  await page.getByLabel('When to use it').fill('A new roast is in.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(saved).toBeVisible()
  // The text before it can come back.
  await page.getByText('Earlier versions', { exact: true }).click()
  await page.getByRole('button', { name: /^Bring back the version/ }).click()
  await expect(page.getByLabel('When to use it')).toHaveValue(
    'A new roast is in the store.'
  )
  await page.getByRole('link', { name: 'All prompts' }).click()
  await expect(
    page.getByRole('link', { name: 'Edit Fresh roast' })
  ).toContainText('Only Coffee roasters')
  await page.getByRole('link', { name: 'Edit Fresh roast' }).click()
  await remove()
  await page.goto(industry)
  await remove()

  await page.getByRole('link', { name: 'Edit Skincare' }).click()
  const text = page.getByLabel('What Autopilot is told about these stores')
  await expect(text).toBeVisible()
  await shot('3-industry')
  const original = await text.inputValue()
  await text.fill('Teach one step at a time.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(saved).toBeVisible()
  await page.getByRole('button', { name: 'Back to the original' }).click()
  await expect(text).toHaveValue(original)
})
