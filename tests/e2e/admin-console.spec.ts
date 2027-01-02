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
  await page.goto('/admin/clients')
  await page
    .getByRole('searchbox', { name: 'Search stores' })
    .fill(`Console Store ${tag}`)
  await page
    .getByRole('button', { name: `Manage Console Store ${tag}` })
    .click()
  const controls = page.getByRole('dialog', { name: `Console Store ${tag}` })
  await controls.getByText('Edit store').click()
  await controls.getByLabel('Time zone').fill('Asia/Kathmandu')
  await controls.getByRole('button', { name: 'Save store' }).click()
  await expect(controls.getByText('Saved.', { exact: true })).toBeVisible()
  await expect(controls.getByLabel('Time zone')).toHaveValue('Asia/Kathmandu')
  await controls.getByRole('link', { name: 'People & support' }).click()
  await expect(page).toHaveURL(/section=people$/)
  await expect(page.getByText('Asia/Kathmandu', { exact: true })).toBeVisible()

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

  // Internal notes stay with this store across reloads.
  await page
    .getByRole('navigation', { name: 'Store sections' })
    .getByRole('link', { name: 'Activity', exact: true })
    .click()
  await page.getByText('Add note', { exact: true }).click()
  await page
    .getByLabel('Note', { exact: true })
    .fill(`Check brand review ${tag}`)
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.getByText('Internal note added.')).toBeVisible()
  await page.reload()
  await expect(
    page.getByText(`Check brand review ${tag}`, { exact: true })
  ).toBeVisible()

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
  await page
    .getByRole('navigation', { name: 'Store sections' })
    .getByRole('link', { name: 'People', exact: true })
    .click()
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
  await page
    .getByRole('navigation', { name: 'Store sections' })
    .getByRole('link', { name: 'People', exact: true })
    .click()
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

// ADM-PROMPTS: the super admin edits an agent's instructions, sees the
// version in use and in the log, then puts the agent back on its code.
test('the super admin edits agent instructions and goes back to code', async ({
  page
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  const tag = `${Date.now().toString(36)}${info.workerIndex}`
  await login(page, 'admin')
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Prompt library' })
    .click()
  await page.getByText('Models and technical settings', { exact: true }).click()
  await expect(
    page.getByRole('table', { name: 'Model per tier' })
  ).toBeVisible()
  await page
    .getByRole('table', { name: 'Building an email agents' })
    .getByRole('link', { name: 'Open Brand inspector' })
    .click()
  await expect(
    page.getByRole('heading', { name: /^Instructions in use: / })
  ).toBeVisible()

  // The form is closed until asked, and opens with the instructions in use.
  await expect(page.getByLabel('Instructions', { exact: true })).toBeHidden()
  await page.getByText('Edit instructions').click()
  const box = page.getByLabel('Instructions', { exact: true })
  await expect(box).not.toHaveValue('')
  await box.fill(`Check the email against the brand book. Test ${tag}.`)
  await page.getByLabel('Tier (which model runs it)').selectOption('plan')
  await page.getByLabel('What changed (shown in the admin log)').fill(tag)
  await page.getByRole('button', { name: 'Save and use' }).click()
  await expect(page.getByText(/^Saved as version \d+\./)).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: /^Instructions in use: edit \d+$/ })
  ).toBeVisible()
  await expect(page.locator('pre').getByText(`Test ${tag}.`)).toBeVisible()
  await expect(
    page.getByRole('table', { name: 'Saved versions' }).getByText(tag)
  ).toBeVisible()

  // Back to code: the edit stays saved, the code runs again.
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Back to code' }).click()
  await expect(
    page.getByText(
      'The Brand inspector now uses the instructions in code again.'
    )
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Instructions in use: code' })
  ).toBeVisible()

  await page.goto('/admin/log')
  const log = page.getByRole('table', { name: 'Admin log' })
  await expect(
    log.getByText(
      new RegExp(
        `Saved version \\d+ of the Brand inspector instructions \\(tier Planning\\): ${tag}`
      )
    )
  ).toBeVisible()
  await expect(
    log
      .getByText('Put the Brand inspector back on its instructions in code')
      .first()
  ).toBeVisible()
})

// ADM-PLANS: the super admin creates a plan, puts a new store on it in a
// trial, marks it paying, and finds it all in the admin log.
test('the super admin makes a plan and puts a store on it', async ({
  page
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  const tag = `${Date.now().toString(36)}${info.workerIndex}`
  await login(page, 'admin')
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Plans and billing' })
    .click()
  await expect(page.getByRole('table', { name: 'Store plans' })).toBeVisible()

  // The form is closed until asked.
  await expect(page.getByLabel('Price in US dollars')).toBeHidden()
  await page.getByText('Create a plan').click()
  await page.getByLabel('Name', { exact: true }).fill(`Plan ${tag}`)
  await page.getByLabel('Price in US dollars').fill('49')
  await page.getByLabel('Emails a cycle (empty: no limit)').fill('8')
  await page.getByLabel('Trial days (0: no trial)').fill('14')
  await page.getByLabel('Free GROS credits a cycle, US dollars').fill('5')
  await page.getByLabel('Free credits a day at most, US dollars').fill('0.50')
  await page.getByRole('button', { name: 'Create plan' }).click()
  await expect(page.getByText(`Created Plan ${tag}.`)).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('table', { name: 'Plans' }).getByText(`Plan ${tag}`)
  ).toBeVisible()

  // A new store goes on the plan, in a trial.
  await page.goto('/admin/clients')
  await page.getByText('Create a store').click()
  await page.getByLabel('Store name').fill(`Plan Store ${tag}`)
  await page
    .getByLabel('Store address (letters, numbers and hyphens)')
    .fill(`plan-${tag}`)
  await page.getByLabel("Owner's email").fill('owner@grey-retention.test')
  await page.getByRole('button', { name: 'Create store' }).click()
  await expect(page).toHaveURL(/\/admin\/clients\/[0-9a-f-]+\?created=1/, {
    timeout: 15_000
  })
  await page
    .getByRole('navigation', { name: 'Store sections' })
    .getByRole('link', { name: 'Usage & billing', exact: true })
    .click()
  const card = page.getByRole('region', { name: 'Plan and billing' })
  await card.getByText('Change plan').click()
  await card.getByLabel('Plan', { exact: true }).selectOption({
    label: `Plan ${tag}: $49.00 every 30 days, 14-day trial`
  })
  await card.getByLabel('Billing status', { exact: true }).selectOption('trial')
  page.once('dialog', (d) => d.accept())
  await card.getByRole('button', { name: 'Start this plan now' }).click()
  await expect(
    page.getByText('Saved. A new cycle started now with this plan’s limits.')
  ).toBeVisible()
  await page.reload()
  await expect(
    page
      .getByRole('region', { name: 'Cycle limits' })
      .getByText('8', { exact: true })
  ).toBeVisible()

  // A per-store override changes this cycle without replacing the plan.
  const limits = page.getByRole('region', { name: 'Cycle limits' })
  await limits.getByText('Change cycle limits').click()
  await limits.getByLabel('Free credits this cycle, USD').fill('6')
  await limits.getByLabel('Free credits a day at most, USD').fill('0.75')
  await limits.getByLabel('Emails this cycle (empty: unlimited)').fill('10')
  await limits
    .getByLabel('Reason', { exact: true })
    .fill(`Pilot allowance ${tag}`)
  await limits.getByRole('button', { name: 'Save cycle limits' }).click()
  await expect(
    limits.getByText(
      'Cycle limits saved. Existing usage and the renewal date are unchanged.'
    )
  ).toBeVisible()
  await page.reload()
  await expect(limits.getByText('$6.00', { exact: true })).toBeVisible()
  await expect(limits.getByText('10', { exact: true })).toBeVisible()

  // Then it pays.
  await card.getByText('Change billing status').click()
  await card.getByLabel('New billing status').selectOption('paying')
  page.once('dialog', (d) => d.accept())
  await card.getByRole('button', { name: 'Save status' }).click()
  await expect(page.getByText('Billing status saved.')).toBeVisible()

  await page.goto('/admin/log')
  const log = page.getByRole('table', { name: 'Admin log' })
  await expect(log.getByText(`Created the plan Plan ${tag}`)).toBeVisible()
  await expect(
    log.getByText(`Put Plan Store ${tag} on Plan ${tag}, trial for 14 days`)
  ).toBeVisible()
  await expect(
    log.getByText(`Set Plan Store ${tag}’s billing to paying`)
  ).toBeVisible()
})

// ADM-TEMPLATES: the super admin opens the email block library; when the
// library has blocks, retires one for every store and brings it back.
test('the super admin sees the email block library and retires a block', async ({
  page
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  await login(page, 'admin')
  await page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Email blocks', exact: true })
    .click()
  await expect(
    page.getByRole('combobox', { name: 'Section category' })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Crawl emails' })).toBeVisible()

  const items = page
    .getByRole('list', { name: 'Block list' })
    .getByRole('listitem')
  if ((await items.count()) > 0) {
    const first = items.first()
    const name = await first.getAttribute('aria-label')
    await first.getByText('Retire for every store').click()
    await first.getByLabel('Why (the admin log keeps it)').fill('E2E check')
    await first.getByRole('button', { name: /Retire this block/ }).click()
    await expect(
      page.getByText('Retired. No store gets this block in a new email.')
    ).toBeVisible()
    await page
      .getByRole('navigation', { name: 'Block state' })
      .getByRole('link', { name: /^Retired/ })
      .click()
    await expect(page).toHaveURL(/state=retired/)
    const back = page
      .getByRole('list', { name: 'Block list' })
      .getByRole('listitem', { name: name ?? '' })
      .filter({ hasText: 'E2E check' })
      .first()
    await expect(back.getByText(/E2E check/)).toBeVisible()
    await back.getByRole('button', { name: /Use it again/ }).click()
    await expect(
      page.getByText('Back in use. Stores can get this block again.')
    ).toBeVisible()
  } else {
    await expect(
      page.getByText('Crawl emails to collect reusable sections.', {
        exact: true
      })
    ).toBeVisible()
  }
})
