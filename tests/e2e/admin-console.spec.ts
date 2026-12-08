import { expect, test } from '@playwright/test'
import { login } from './accounts'

// ADM-CONSOLE: the super admin creates a store for a customer, adds a
// person to it, invites an admin and finds it all in the admin log.
test('the super admin runs stores, people and the admin team', async ({
  page
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  const tag = `${Date.now().toString(36)}${info.workerIndex}`
  await login(page, 'admin')

  // Stores: the sidebar opens them; the create form is closed until asked.
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Stores' })
    .click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Stores' })
  ).toBeVisible()
  await expect(page.getByLabel('Store name')).toBeHidden()
  await page.getByText('Create a store').click()
  await page.getByLabel('Store name').fill(`Console Store ${tag}`)
  await page
    .getByLabel('Store address (letters, numbers and hyphens)')
    .fill(`console-${tag}`)
  await page.getByLabel("Owner's email").fill('owner@grey-retention.test')
  await page.getByRole('button', { name: 'Create store' }).click()
  await expect(page).toHaveURL(/\/admin\/clients\/[0-9a-f-]+\?created=1/, {
    timeout: 15_000
  })
  await expect(page.getByText('Store created.')).toBeVisible()
  const people = page.getByRole('table', { name: 'People' })
  await expect(people.getByText('owner@grey-retention.test')).toBeVisible()

  // A person with no account is invited; the invite can be renewed.
  await page.getByText('Add a person').click()
  await page.getByLabel('Email').fill(`helper-${tag}@example.test`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText(/Invite saved for helper-/)).toBeVisible()
  await page.reload()
  const invites = page.getByRole('table', { name: 'Open invites' })
  await expect(invites.getByText(`helper-${tag}@example.test`)).toBeVisible()
  await invites.getByRole('button', { name: /^Renew/ }).click()
  await expect(page.getByText('Invite renewed for 7 more days.')).toBeVisible()

  // The admin team: invite an admin.
  await page.goto('/admin/team')
  await page.getByText('Invite an admin').click()
  await page.getByLabel('Email').fill(`ops-${tag}@example.test`)
  await page.getByRole('button', { name: 'Send invite' }).click()
  await expect(page.getByText(/Invite saved for ops-/)).toBeVisible()

  // The log has all three, newest first.
  await page.goto('/admin/log')
  const log = page.getByRole('table', { name: 'Admin log' })
  await expect(
    log.getByText(`Invited ops-${tag}@example.test to the admin team as Admin`)
  ).toBeVisible()
  await expect(
    log.getByText(`Invited helper-${tag}@example.test as Staff`)
  ).toBeVisible()
  await expect(
    log.getByText(
      `Created the store Console Store ${tag} with owner@grey-retention.test as owner`
    )
  ).toBeVisible()
})

test('the super admin reads AI cost and Klaviyo health and sets the cap', async ({
  page
}) => {
  await login(page, 'admin')
  await page.goto('/admin/ai')
  await expect(page.getByRole('heading', { name: 'AI cost' })).toBeVisible()
  await page.getByText('Change the cap').click()
  await page.getByLabel('Daily cap in US dollars').fill('0.75')
  await page.getByRole('button', { name: 'Save cap' }).click()
  await expect(
    page.getByRole('heading', { name: /of \$0\.75 today/ })
  ).toBeVisible()
  // Put the seeded cap back for the other journeys.
  await page.getByLabel('Daily cap in US dollars').fill('0.50')
  await page.getByRole('button', { name: 'Save cap' }).click()
  await expect(
    page.getByRole('heading', { name: /of \$0\.50 today/ })
  ).toBeVisible()
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Klaviyo health' })
    .click()
  await expect(
    page.getByRole('table', { name: 'Klaviyo per store' })
  ).toBeVisible()
  await expect(
    page.getByRole('table', { name: 'Klaviyo switches' })
  ).toBeVisible()
})

// ADM-SUPPORT: the admin opens a store as support, sees the banner inside
// the app, ends the visit and finds it on the store page and in the log.
test('the admin visits a store as support and ends the visit', async ({
  page
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  await login(page, 'admin')
  await page.goto('/admin/clients/00000000-0000-4000-8000-000000000102')
  await page.getByText('Open as support').click()
  await page.getByLabel('Why (the store sees this)').fill('Check the drafts')
  await page.getByRole('button', { name: 'Open the store' }).click()
  const banner = page.getByRole('region', { name: 'GROS support visit' })
  await expect(banner).toContainText(
    'You are inside Isolation Fixture as GROS support until'
  )
  await banner.getByRole('button', { name: 'End my visit' }).click()
  await expect(page).toHaveURL(
    /\/admin\/clients\/00000000-0000-4000-8000-000000000102$/
  )
  const visits = page.getByRole('table', { name: 'Support visits' })
  await expect(visits.getByText('Check the drafts').first()).toBeVisible()
  await expect(visits.getByText(/^Ended/).first()).toBeVisible()
  await page.goto('/admin/log?store=00000000-0000-4000-8000-000000000102')
  await expect(
    page
      .getByRole('table', { name: 'Admin log' })
      .getByText(
        'Opened Isolation Fixture as support for 1 hour: Check the drafts'
      )
      .first()
  ).toBeVisible()
})
