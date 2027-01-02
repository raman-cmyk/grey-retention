import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { login } from './accounts'
import { setupTitle } from './setup-walk'

// ONB-CLIENT-001: from the website's own sign up page to the first page of
// setup, by the real form. The local stack asks for no confirm email.
test('a new client signs up and makes a store, even with a name that is taken', async ({
  page
}) => {
  test.setTimeout(90_000)
  const brand = `Cedar ${randomUUID().slice(0, 8)}`
  for (const turn of [1, 2]) {
    await page.goto('/signup')
    await page.getByLabel('Name').fill('Sam Cedar')
    await page
      .getByLabel('Work email')
      .fill(`client-${turn}-${randomUUID()}@grey-retention.test`)
    await page.getByLabel('Password').fill(randomUUID())
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page).toHaveURL(/\/onboarding$/)
    await page.getByLabel('What is your brand called?').fill(brand)
    await page
      .getByRole('button', { name: 'Create workspace', exact: true })
      .click()
    await expect(page).toHaveURL(/\/setup$/)
    await expect(setupTitle(page, 'Connect your store')).toBeVisible()
    await expect(page.getByLabel('Store name')).toHaveValue(brand)
    await page.context().clearCookies()
  }
})

test('an email link that came back to the home page goes on to sign in', async ({
  page
}) => {
  await page.goto('/?code=not-a-real-code')
  await expect(page).toHaveURL(/\/login\?error=callback$/)
})

test('a message from the website reaches the admin', async ({ page }) => {
  const name = `Visitor ${randomUUID().slice(0, 8)}`
  await page.goto('/contact')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(`${randomUUID()}@grey-retention.test`)
  await page.getByLabel('Message').fill('Can GROS work with two stores?')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByText('We got your message')).toBeVisible()
  await login(page, 'admin')
  await page.goto('/admin/new-clients')
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row).toContainText('Can GROS work with two stores?')
  await row.getByRole('button', { name: 'Mark answered' }).click()
  await expect(row.getByRole('button', { name: 'Open again' })).toBeVisible()
})

test('a sign in sent before the page is ready still gets its answer', async ({
  page
}) => {
  // The page's own scripts never arrive, as on a slow connection.
  await page.route(/\.js(\?|$)/, (route) => route.abort())
  await page.goto('/login')
  await page.getByLabel('Email').fill('nobody@grey-retention.test')
  await page.getByLabel('Password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible()
})
