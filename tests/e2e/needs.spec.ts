import { test, expect, type Page } from '@playwright/test'
import { newOwner, ownerWithTeammate } from './new-owner'

// ONB-203: What GROS needs, from the Brand page, on a laptop and a phone.
// Each test makes its own workspace on the disposable local stack.

const region = (page: Page, name: string) =>
  page.getByRole('region', { name, exact: true })

/** No sideways scroll, and every control at least 44 px and on screen. */
async function fits(page: Page) {
  const found = await page.evaluate(() => ({
    sideways: document.documentElement.scrollWidth > innerWidth,
    small: [
      ...document.querySelectorAll<HTMLElement>(
        'main a, main button, main summary'
      )
    ]
      .filter((el) => {
        const box = el.getBoundingClientRect()
        return box.width > 0 && (box.height < 44 || box.right > innerWidth)
      })
      .map((el) => el.textContent?.trim())
  }))
  expect(found).toEqual({ sideways: false, small: [] })
}

test('ONB-203 a new owner sees what is left, opens a line and checks again', async ({
  page
}) => {
  await newOwner(page, { prefix: 'needs', name: 'Cedar Lane' })
  await page.goto('/brand')
  await page.getByRole('link', { name: 'What GROS needs', exact: true }).click()
  await expect(page).toHaveURL(/\/brand\/needs$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'What GROS needs' })
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: /^\d+ of 16 ready$/ })
  ).toBeVisible()
  await expect(page.locator('main details')).toHaveCount(16)
  // A new workspace has no store line yet, so popups wait for the owner.
  await expect(region(page, 'Left for you')).toContainText(
    'GROS line on the store'
  )
  const line = region(page, 'Store')
    .locator('details')
    .filter({ hasText: 'GROS line on the store' })
  await expect(line).toContainText('Needs you')
  await expect(line.getByText('popups wait')).toBeVisible()
  // A line opens and closes with the keyboard.
  await line.locator('summary').focus()
  await page.keyboard.press('Enter')
  await expect(line.getByText('popups wait')).toBeHidden()
  await fits(page)

  await page.getByRole('button', { name: 'Check now', exact: true }).click()
  // Every need was read, and the store line still waits for the owner.
  await expect(page.getByText(/^Checked\. \d+ needs? you\.$/)).toBeVisible()
  // Nothing that never worked is called stopped on Home.
  await page.goto('/home')
  await expect(region(page, 'Campaign results')).toBeVisible()
  await expect(region(page, 'Klaviyo stopped working')).toHaveCount(0)
})

test('ONB-203 a teammate only looks', async ({ page }) => {
  const teammate = await ownerWithTeammate(page, {
    prefix: 'needs-team',
    name: 'Cedar Lane'
  })
  await page.context().clearCookies()
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(teammate.email)
  await page.getByLabel('Password', { exact: true }).fill(teammate.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/(setup|home)$/)
  await page.goto('/brand/needs')
  await expect(region(page, 'Left for you')).toContainText(
    'The workspace owner can fix this'
  )
  await expect(
    page.getByRole('button', { name: 'Check now', exact: true })
  ).toHaveCount(0)
})
