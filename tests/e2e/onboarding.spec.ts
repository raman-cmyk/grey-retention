import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { runReaders } from './readers'
import {
  confirmBrandPages,
  connectKlaviyo,
  noOffers,
  setupTitle
} from './setup-walk'

// UI-ONBe: a new owner creates a workspace, lands on /setup and walks the
// ten steps to Ready, doing what needs no read while his website
// is still being read. Sample Klaviyo only: the key's format is checked.
test('a new owner creates a workspace and sets up the store to Home', async ({
  page,
  request
}) => {
  test.setTimeout(90_000)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (
    process.env.GREY_LOCAL_E2E !== '1' ||
    !url ||
    !['localhost', '127.0.0.1'].includes(new URL(url).hostname)
  )
    throw new Error(
      'Onboarding acceptance requires a disposable loopback database.'
    )
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false }
  })
  const suffix = randomUUID()
  const email = `onboarding-${suffix}@grey-retention.test`
  const password = randomUUID()
  const result = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true
  })
  expect(result.error).toBeNull()

  await page.goto('/setup')
  await expect(page).toHaveURL(/\/login/)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/onboarding$/)
  const name = `Setup ${suffix.slice(0, 8)}`
  await page.getByLabel('What is your brand called?').fill(name)
  await page
    .getByRole('button', { name: 'Create workspace', exact: true })
    .click()

  // A new workspace lands on the setup flow, at Connect.
  await expect(page).toHaveURL(/\/setup$/)
  await expect(setupTitle(page, 'Connect your store')).toBeVisible()
  await expect(page.getByLabel('Store name')).toHaveValue(name)
  await page.getByLabel('Your store’s address').fill('setup-store.example')
  await page.getByRole('button', { name: 'Save store' }).click()
  // Still on Connect: Klaviyo is on the same page.
  await expect(page.getByText('setup-store.example')).toBeVisible()
  await connectKlaviyo(page)
  await page.getByRole('link', { name: 'Read my store', exact: true }).click()
  await expect(setupTitle(page, 'Studying your brand')).toBeVisible()

  // The website is read first (it can take hours): Look waits, and he goes
  // on with the rest meanwhile.
  await page.getByRole('link', { name: 'See what we found' }).click()
  const steps = page.getByRole('list', { name: 'Steps' })
  await expect(
    steps.getByRole('link', { name: /Look.*Reading your website/ })
  ).toBeVisible()
  await expect(setupTitle(page, 'Your products')).toBeVisible()
  await page.getByRole('button', { name: 'Looks right' }).click()
  await confirmBrandPages(page)
  await noOffers(page)
  // A real store cannot follow a real brand yet: it skips.
  await page.getByRole('button', { name: 'Skip for now' }).click()

  // Only the waiting Look is left: no Finish yet, and Home is the way on.
  await expect(setupTitle(page, 'Almost ready')).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Before you finish' })
  ).toContainText('GROS is still reading')
  await expect(page.getByRole('button', { name: 'Finish' })).toHaveCount(0)
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Open Home', exact: true })
    .click()
  await expect(page).toHaveURL(/\/home$/)

  // Once it was read, Look is Now again, then the check.
  await runReaders(request)
  await page.goto('/setup')
  await expect(setupTitle(page, 'Your look')).toBeVisible()
  await page.getByRole('button', { name: 'Looks right' }).click()
  await expect(setupTitle(page, 'Final check')).toBeVisible()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(setupTitle(page, 'GROS is ready')).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Plan my emails' })
  ).toHaveAttribute('href', '/plan')
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Open Home', exact: true })
    .click()
  await expect(page).toHaveURL(/\/home$/)
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: 'Let GROS run your campaigns'
    })
  ).toBeVisible()

  // Finished: setup alone goes Home; a done step still opens, by its old
  // name too.
  await page.goto('/setup')
  await expect(page).toHaveURL(/\/home$/)
  await page.goto('/setup?step=store')
  await page.getByText('Change website').click()
  const website = page.getByLabel('Your store’s address')
  await expect(website).toHaveValue('setup-store.example')
  // A new website after finishing: the look is confirmed again first, not
  // Home. The new website's own read is queued, so Look waits for it
  // (ONB-SITEa: the old website's read does not count) and the check says
  // so; once it is read, Look opens and confirming it goes Home.
  await website.fill('setup-store-two.example')
  await page.getByRole('button', { name: 'Save store' }).click()
  await expect(page.getByText('setup-store-two.example')).toBeVisible()
  await page.goto('/setup')
  await expect(setupTitle(page, 'Almost ready')).toBeVisible()
  await runReaders(request)
  await page.reload()
  await expect(setupTitle(page, 'Your look')).toBeVisible()
  await page.getByRole('button', { name: 'Looks right' }).click()
  await expect(page).toHaveURL(/\/home$/)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})
