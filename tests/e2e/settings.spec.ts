import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { login } from './accounts'
import { newOwner, ownerWithTeammate } from './new-owner'

test('UI-SETa the owner sets the biggest discount and adds and removes a code', async ({
  page
}) => {
  await newOwner(page, { prefix: 'settings', name: 'Settings studio' })
  await page.goto('/settings')
  await expect(
    page.getByRole('heading', { name: 'Settings', level: 1 })
  ).toBeVisible()
  await expect(page).toHaveTitle(/Settings/)
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'aria-current',
    'page'
  )

  // The timezone is the workspace's, with the store's time now.
  const zone = page.getByRole('region', { name: 'Timezone' })
  await expect(zone.getByText('Asia/Kathmandu (UTC+05:45)')).toBeVisible()
  await expect(zone.locator('time')).toHaveText(
    /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2} \d{4} · \d{1,2}:\d{2} [AP]M$/
  )

  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Campaign rules' })
    .click()
  const max = page.getByRole('region', { name: 'Biggest discount' })
  await expect(max).toContainText('Not set')
  await max.getByLabel('Percent off, 0 to 100').fill('120')
  await max.getByRole('button', { name: 'Save biggest discount' }).click()
  await expect(
    max.getByText('Enter a whole number from 0 to 100.')
  ).toBeVisible()
  // A refusal keeps what was typed.
  await expect(max.getByLabel('Percent off, 0 to 100')).toHaveValue('120')
  await max.getByLabel('Percent off, 0 to 100').fill('20')
  await max.getByRole('button', { name: 'Save biggest discount' }).click()
  await expect(
    max.getByText('Saved. New emails offer at most 20% off.')
  ).toBeVisible()
  await page.reload()
  await expect(max.getByText('20%', { exact: true })).toBeVisible()

  const codes = page.getByRole('region', { name: 'Discount codes' })
  await expect(codes.getByText('No codes yet.', { exact: false })).toBeVisible()
  await codes.getByLabel('Code', { exact: true }).fill('WELCOME15')
  await codes.getByLabel('Percent off', { exact: true }).fill('15')
  await codes.getByRole('button', { name: 'Add code' }).click()
  await expect(
    codes.getByText('Added WELCOME15. Agents can use it in new emails.')
  ).toBeVisible()
  const row = codes.getByRole('listitem').filter({ hasText: 'WELCOME15' })
  await expect(row).toContainText('15% off · No end date')
  // The same code again is refused, and the fields keep it.
  await codes.getByLabel('Code', { exact: true }).fill('WELCOME15')
  await codes.getByLabel('Percent off', { exact: true }).fill('15')
  await codes.getByRole('button', { name: 'Add code' }).click()
  await expect(
    codes.getByText('WELCOME15 is already in your list.')
  ).toBeVisible()
  await expect(codes.getByLabel('Code', { exact: true })).toHaveValue(
    'WELCOME15'
  )
  await codes.getByRole('button', { name: 'Remove: WELCOME15' }).click()
  await expect(row).toHaveCount(0)
  // The answer stays though its row has gone.
  await expect(
    codes.getByText('Removed. New emails will not use it.')
  ).toBeVisible()

  // Who changed what, newest first, each by you (UI-SETc).
  await page.reload()
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Activity', exact: true })
    .click()
  const changes = page
    .getByRole('region', { name: 'Recent changes' })
    .getByRole('listitem')
  for (const [i, text] of [
    'Code WELCOME15 retired',
    'Code WELCOME15 added (15% off)',
    'Max discount set to 20%'
  ].entries()) {
    await expect(changes.nth(i)).toContainText(text)
    await expect(changes.nth(i)).toContainText('by you')
  }

  // Klaviyo is not connected here; the team and the account link on.
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Connections', exact: true })
    .click()
  const klaviyo = page.getByRole('region', { name: 'Klaviyo', exact: true })
  await expect(klaviyo.getByText('Needs you')).toBeVisible()
  await expect(
    klaviyo.getByRole('button', { name: 'Connect Klaviyo' })
  ).toBeVisible()
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Team & access', exact: true })
    .click()
  await expect(
    page.getByRole('region', { name: 'Team' }).getByText('Members')
  ).toBeVisible()
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'General', exact: true })
    .click()
  await page
    .getByRole('region', { name: 'Account' })
    .getByRole('link', { name: 'Edit account' })
    .click()
  await expect(page).toHaveURL(/\/settings\/account$/)
})

test('UI-SETb the owner invites, resends and cancels on the Team card', async ({
  page
}) => {
  await newOwner(page, { prefix: 'settings-team', name: 'Settings team' })
  await page.goto('/settings')
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Team & access', exact: true })
    .click()
  const team = page.getByRole('region', { name: 'Team' })
  const me = team.getByRole('list', { name: 'Members' }).getByRole('listitem')
  await expect(me).toHaveCount(1)
  await expect(me).toContainText('(you)')
  await expect(me).toContainText('Owner')
  // Nobody changes their own access.
  await expect(me.getByRole('button')).toHaveCount(0)

  // A refusal stays under Email, which keeps what was typed.
  const email = team.getByLabel('Email', { exact: true })
  await email.fill('not-an-email')
  await team.getByRole('button', { name: 'Invite as Staff' }).click()
  await expect(team.getByRole('alert')).toHaveText(
    'Enter an email address like name@company.com.'
  )
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveValue('not-an-email')

  const newcomer = `newcomer-${randomUUID().slice(0, 8)}@example.com`
  await email.fill(newcomer)
  await team.getByRole('button', { name: 'Invite as Manager' }).click()
  await expect(
    team.getByText(`Invite saved for ${newcomer} as Manager.`, {
      exact: false
    })
  ).toBeVisible()
  await expect(team.getByText(/no email was sent/i)).toBeVisible()
  await expect(email).toHaveValue('')
  const invite = team
    .getByRole('list', { name: 'Pending invites' })
    .getByRole('listitem')
    .filter({ hasText: newcomer })
  await expect(invite).toContainText('Invited as Manager · Expires in')
  await expect(
    team.getByText('Open invites', { exact: true }).locator('..')
  ).toHaveText('Open invites1')
  // A second invite to the same address is refused.
  await email.fill(newcomer)
  await team.getByRole('button', { name: 'Invite as Staff' }).click()
  await expect(team.getByRole('alert')).toContainText('already has an invite')

  await invite.getByRole('button', { name: `Resend: ${newcomer}` }).click()
  await expect(
    team.getByText(/^Invite renewed for 7 more days\. No email was sent/)
  ).toBeVisible()
  await invite
    .getByRole('button', { name: `Cancel invite: ${newcomer}` })
    .click()
  await expect(invite).toHaveCount(0)
  // The answer stays though its row has gone.
  await expect(team.getByText('Invite cancelled.')).toBeVisible()
  await page.reload()
  await expect(team.getByText(newcomer)).toHaveCount(0)
  // Recent changes says so, by you (UI-SETc).
  await expect(team.getByRole('link')).toHaveCount(0)
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Activity', exact: true })
    .click()
  await expect(
    page
      .getByRole('region', { name: 'Recent changes' })
      .getByRole('listitem')
      .filter({ hasText: `Invite to ${newcomer} cancelled` })
  ).toContainText('by you')
  // The old Team page is retired: its address opens Settings (UI-SETc).
  await page.goto('/team')
  await expect(page).toHaveURL(/\/settings\?section=team$/)
  await expect(
    page.getByRole('heading', { name: 'Settings', level: 1 })
  ).toBeVisible()
})

test('UI-SETb the owner makes a teammate Manager, then Staff, and deactivates and reactivates them', async ({
  page
}) => {
  const mate = await ownerWithTeammate(page, {
    prefix: 'settings-mate',
    name: 'Mates'
  })
  await page.goto('/settings')
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Team & access', exact: true })
    .click()
  const team = page.getByRole('region', { name: 'Team' })
  const email = team.getByLabel('Email', { exact: true })
  const invite = async (refusal: RegExp | string) => {
    await email.fill(mate.email)
    await team.getByRole('button', { name: 'Invite as Staff' }).click()
    await expect(team.getByRole('alert')).toContainText(refusal)
  }
  // Someone already on the team is not invited again.
  await invite('This person is already on the team.')
  const row = team
    .getByRole('list', { name: 'Members' })
    .getByRole('listitem')
    .filter({ hasText: 'Sam Teammate' })
  await expect(row).toContainText('· Staff')
  const members = team.getByText('Members', { exact: true }).locator('..')
  await expect(members).toHaveText('Members2')
  // Each change asks first (the browser's confirm), then says what it did.
  const press = async (name: string, answer: string) => {
    page.once('dialog', (dialog) => void dialog.accept())
    await row.getByRole('button', { name }).click()
    await expect(team.getByText(answer)).toBeVisible()
  }
  await press('Make Manager: Sam Teammate', 'Sam Teammate is now a Manager.')
  await expect(row).toContainText('· Manager')
  await press('Make Staff: Sam Teammate', 'Sam Teammate is now Staff.')
  await expect(row).toContainText('· Staff')
  await press('Deactivate: Sam Teammate', 'Sam Teammate was deactivated.')
  await expect(row).toContainText('Deactivated')
  await expect(members).toHaveText('Members1')
  // A deactivated teammate is reactivated, not invited again.
  await invite(/Use Reactivate/)
  await press('Reactivate: Sam Teammate', 'Sam Teammate was reactivated.')
  await expect(row).not.toContainText('Deactivated')
  await page.reload()
  await expect(row).toContainText('· Staff')
  await expect(
    row.getByRole('button', { name: 'Deactivate: Sam Teammate' })
  ).toBeVisible()
  // Who changed what, each by you (UI-SETc).
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Activity', exact: true })
    .click()
  const changes = page
    .getByRole('region', { name: 'Recent changes' })
    .getByRole('listitem')
  for (const text of [
    'Sam Teammate was reactivated',
    'Sam Teammate was deactivated',
    'Sam Teammate is now Staff',
    'Sam Teammate is now a Manager'
  ])
    await expect(changes.filter({ hasText: text }).first()).toContainText(
      'by you'
    )
})

test('PICK-WIRE the owner sets a margin floor and a revenue goal in Settings (#39, #33)', async ({
  page
}, info) => {
  test.skip(
    info.project.name.startsWith('mobile'),
    'Form check; one layout is enough'
  )
  await newOwner(page, { prefix: 'settings-floor', name: 'Floor studio' })
  await page.goto('/settings')
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Campaign rules', exact: true })
    .click()
  const floor = page.getByRole('region', { name: 'Margin floor' })
  await expect(floor).toContainText('Not set')
  await floor.getByLabel('Your usual margin on a sale, %').fill('60')
  await floor.getByLabel('The lowest margin you accept on a sale, %').fill('30')
  // The margin floor lives with the biggest discount, so that comes first.
  await floor.getByRole('button', { name: 'Save margin floor' }).click()
  await expect(
    floor.getByText('Save your biggest discount first.')
  ).toBeVisible()
  const max = page.getByRole('region', { name: 'Biggest discount' })
  await max.getByLabel('Percent off, 0 to 100').fill('50')
  await max.getByRole('button', { name: 'Save biggest discount' }).click()
  await expect(
    max.getByText('Saved. New emails offer at most 50% off.')
  ).toBeVisible()
  await page.reload()
  await floor.getByLabel('Your usual margin on a sale, %').fill('60')
  await floor.getByLabel('The lowest margin you accept on a sale, %').fill('70')
  await floor.getByRole('button', { name: 'Save margin floor' }).click()
  await expect(
    floor.getByText(
      'The lowest margin you accept must be below your usual margin of 60%.'
    )
  ).toBeVisible()
  await floor.getByLabel('The lowest margin you accept on a sale, %').fill('30')
  await floor.getByRole('button', { name: 'Save margin floor' }).click()
  await expect(floor.getByText(/at most 42% off/)).toBeVisible()
  await page.reload()
  await expect(floor).toContainText(
    'On your 60% margin, no email offers more than 42% off.'
  )

  const goal = page.getByRole('region', { name: 'Revenue goal' })
  await expect(goal).toContainText('Not set')
  await goal.getByLabel(/^Goal, like/).fill('20% off')
  await goal.getByRole('button', { name: 'Save goal' }).click()
  await expect(goal.getByText(/^Type one amount/)).toBeVisible()
  await goal.getByLabel(/^Goal, like/).fill('20,000 USD this month')
  await goal.getByRole('button', { name: 'Save goal' }).click()
  await expect(goal.getByText(/^Saved\. The goal for /)).toBeVisible()
  await page.reload()
  await expect(goal).toContainText('$20,000')
  await goal.getByRole('button', { name: /^Remove the .* goal$/ }).click()
  await expect(goal.getByText(/^Removed the goal for /)).toBeVisible()
  await page.reload()
  await expect(goal).toContainText('Not set')
})

test('UI-SETa staff see Settings without the owner’s controls', async ({
  page
}, info) => {
  test.skip(
    info.project.name.startsWith('mobile'),
    'Role check; one layout is enough'
  )
  await login(page, 'staff')
  await page.goto('/settings')
  await expect(
    page.getByRole('heading', { name: 'Settings', level: 1 })
  ).toBeVisible()
  const forbidden = [
    'Save biggest discount',
    'Save margin floor',
    'Save goal',
    'Add code',
    'Remove',
    'Connect Klaviyo',
    'Change key',
    'Disconnect',
    'Save timezone',
    // UI-SETb: staff see the team, but no button changes it.
    'Invite as',
    'Copy link',
    'Resend',
    'Cancel invite',
    'Make Manager',
    'Make Staff',
    'Deactivate',
    'Reactivate'
  ]
  for (const section of [
    'General',
    'Campaign rules',
    'Connections',
    'Team & access',
    'Help & feedback'
  ]) {
    await page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: section, exact: true })
      .click()
    for (const name of forbidden)
      await expect(page.getByRole('button', { name })).toHaveCount(0)
  }
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Team & access', exact: true })
    .click()
  const team = page.getByRole('region', { name: 'Team' })
  await expect(
    team
      .getByRole('list', { name: 'Members' })
      .getByRole('listitem')
      .filter({ hasText: '(you)' })
  ).toContainText('Staff')
  await expect(team.getByLabel('Email', { exact: true })).toHaveCount(0)
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Connections', exact: true })
    .click()
  await expect(
    page.getByText('Only the workspace owner can change Klaviyo.')
  ).toBeVisible()
  await expect(page.getByLabel('Change timezone')).toHaveCount(0)
  // Who changed what is for the owner and managers only (UI-SETc).
  await expect(
    page.getByRole('region', { name: 'Recent changes' })
  ).toHaveCount(0)
})

test('UI-SETa Settings fits 375px', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'Sets its own viewport')
  await page.setViewportSize({ width: 375, height: 812 })
  await login(page, 'owner')
  await page.goto('/settings')
  await expect(
    page.getByRole('heading', { name: 'Settings', level: 1 })
  ).toBeVisible()
  for (const section of [
    'General',
    'Campaign rules',
    'Connections',
    'Team & access',
    'Credits',
    'Activity',
    'Help & feedback'
  ]) {
    await page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: section, exact: true })
      .click()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
  }
})
