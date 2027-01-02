import { test, expect } from '@playwright/test'
import { login } from './accounts'
import { ask, startChat } from './chats'
import { newOwner, ownerWithTeammate } from './new-owner'

test('UC-11 creator-private/shared chats persist and preserve membership boundaries', async ({
  page
}, info) => {
  // Each device uses its own workspace and the normal GROS rate limit.
  const teammate = await ownerWithTeammate(page, {
    prefix: 'gros-privacy',
    name: 'Chat privacy studio'
  })
  // Standalone chat URLs remain compatible; the stable header links Home.
  await page.goto('/gros')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Ask GROS', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'GROS home', exact: true })
  ).toHaveAttribute('href', '/home')
  const privateTitle = `Synthetic private ${info.project.name}`
  await startChat(page, privateTitle)
  await expect(
    page.getByRole('heading', { name: privateTitle, exact: true })
  ).toBeVisible()
  const privateUrl = page.url()
  const question = `Original private question ${info.project.name}`
  await ask(page, { question })
  await expect(page.getByText(question, { exact: true })).toBeVisible()
  await page.reload()
  await expect(
    page.getByText(/AI assistant is not connected to a model yet/).last()
  ).toBeVisible()
  const sharedTitle = `Synthetic shared ${info.project.name}`
  await startChat(page, sharedTitle, 'shared')
  const chat = page.getByRole('region', { name: sharedTitle, exact: true })
  await expect(
    chat.getByRole('heading', { name: sharedTitle, exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Make private', exact: true })
  ).toBeVisible()
  const sharedUrl = page.url()
  const sharedQuestion = `Original shared question ${info.project.name}`
  await ask(page, { question: sharedQuestion })
  await page.reload()
  await expect(page.getByText(sharedQuestion, { exact: true })).toBeVisible()
  await page.context().clearCookies()
  await login(page, 'staff', teammate)
  await page.goto(privateUrl)
  await expect(
    page.getByRole('heading', { name: 'Chat not available', exact: true })
  ).toBeVisible()
  await expect(page.getByText(question, { exact: true })).toHaveCount(0)
  await page.goto(sharedUrl)
  await expect(
    page.getByRole('heading', { name: sharedTitle, exact: true })
  ).toBeVisible()
  await expect(page.getByText(sharedQuestion, { exact: true })).toBeVisible()
  // Only the member who started the chat changes who sees it.
  await expect(
    page.getByRole('button', { name: 'Make private', exact: true })
  ).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await page.screenshot({
    path: `.audit/gros-${info.project.name}.png`,
    fullPage: true
  })
  await page.context().clearCookies()
  await login(page, 'other')
  await page.goto(sharedUrl)
  await expect(
    page.getByRole('heading', { name: 'Chat not available', exact: true })
  ).toBeVisible()
})
test('UC-18 team invitation audit, event and support response survive refresh', async ({
  page
}, info) => {
  await login(page)
  // The team is on Settings (UI-SETb, UI-SETc).
  await page.goto('/settings?section=team')
  const email = `synthetic-${info.project.name}-${Date.now()}@grey-retention.test`
  const team = page.getByRole('region', { name: 'Team' })
  await team.getByLabel('Email', { exact: true }).fill(email)
  await team
    .getByRole('button', { name: 'Invite as Staff', exact: true })
    .click()
  const invitation = team
    .getByRole('list', { name: 'Pending invites' })
    .getByRole('listitem')
    .filter({ hasText: email })
  await expect(invitation).toBeVisible()
  await invitation
    .getByRole('button', { name: `Cancel invite: ${email}`, exact: true })
    .click()
  await expect(invitation).toHaveCount(0)
  await page.reload()
  await expect(team.getByText(email)).toHaveCount(0)
  // The audit survives the refresh.
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Activity', exact: true })
    .click()
  await expect(
    page
      .getByRole('region', { name: 'Recent changes' })
      .getByText(`Invite to ${email} cancelled`, { exact: false })
  ).toBeVisible()
  // Holidays and events are a page under Settings (UI-SETd).
  await page.goto('/settings/holidays')
  const add = page.getByRole('region', { name: 'Add a date' })
  await add
    .getByLabel('Name', { exact: true })
    .fill(`Synthetic event ${info.project.name}`)
  await add.getByLabel('Date', { exact: true }).fill('2027-01-01')
  await add.getByLabel('Type', { exact: true }).selectOption('event')
  await add
    .getByLabel('Notes for GROS (optional)')
    .fill('Original fixture event.')
  await add.getByRole('button', { name: 'Add date', exact: true }).click()
  await expect(
    page.getByText(`Added “Synthetic event ${info.project.name}”.`)
  ).toBeVisible()
  await expect(
    page.getByText(`Synthetic event ${info.project.name}`, { exact: true })
  ).toBeVisible()
  // Support is a card on Settings (UI-SETd).
  await page.goto('/support')
  await expect(page).toHaveURL(/\/settings\?section=help#support$/)
  const subject = `Synthetic support ${info.project.name} ${Date.now().toString(36)}`
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Help & feedback', exact: true })
    .click()
  const support = page.getByRole('region', { name: 'Support' })
  await support.getByLabel('Subject', { exact: true }).fill(subject)
  await support
    .getByLabel('Your question', { exact: true })
    .fill('Original synthetic workflow question.')
  await support
    .getByRole('button', { name: 'Send to support', exact: true })
    .click()
  await expect(
    support.getByText('Sent to support. Their reply shows here.')
  ).toBeVisible()
  const question = support
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: subject, exact: true }) })
    .first()
  await expect(question).toContainText('Open')
  await page.context().clearCookies()
  await login(page, 'admin')
  await page.goto('/admin/support')
  // ADM-MENU-001: each thread is a tile on the admin's Support page.
  const thread = page
    .getByRole('list', { name: 'Support threads' })
    .getByRole('listitem')
    .filter({
      has: page.getByRole('heading', { name: subject, exact: true })
    })
    .first()
  await expect(thread).toContainText('Support · Open')
  await thread
    .getByLabel('Your reply', { exact: true })
    .fill('Original operator response; fixture outcome inspected.')
  await thread
    .getByLabel('After this reply', { exact: true })
    .selectOption('closed')
  await thread
    .getByRole('button', {
      name: `Send reply: ${subject}`,
      exact: true
    })
    .click()
  await expect(thread).toHaveCount(0)
  await page
    .getByRole('navigation', { name: 'Questions' })
    .getByRole('link', { name: 'Closed' })
    .click()
  await expect(thread).toContainText('Support · Closed')
  await expect(
    page.getByText(`Original private question ${info.project.name}`, {
      exact: true
    })
  ).toHaveCount(0)
  await page.context().clearCookies()
  await login(page)
  await page.goto('/settings?section=help#support')
  await expect(
    question.getByText(
      'Original operator response; fixture outcome inspected.',
      {
        exact: true
      }
    )
  ).toBeVisible()
  await page.reload()
  await expect(question).toContainText('Closed')
  // A member's reply opens the closed thread again.
  await question
    .getByLabel(`Your reply to ${subject}`, { exact: true })
    .fill('Thanks, that answers it.')
  await question
    .getByRole('button', { name: `Send reply: ${subject}`, exact: true })
    .click()
  await expect(support.getByText('Reply sent.')).toBeVisible()
  await expect(question).toContainText('Thanks, that answers it.')
  await expect(question).toContainText('Open')
  // GROS answers again and it stops waiting; the store's next message waits.
  await page.context().clearCookies()
  await login(page, 'admin')
  await page.goto('/admin/support')
  await thread.getByLabel('Your reply', { exact: true }).fill('Glad it works.')
  await thread
    .getByRole('button', { name: `Send reply: ${subject}`, exact: true })
    .click()
  await expect(thread).toContainText('Support · In progress')
  await page.context().clearCookies()
  await login(page)
  await page.goto('/settings?section=help#support')
  await expect(question).toContainText('Being looked at')
  await question
    .getByLabel(`Your reply to ${subject}`, { exact: true })
    .fill('One more question.')
  await question
    .getByRole('button', { name: `Send reply: ${subject}`, exact: true })
    .click()
  await expect(question).toContainText('One more question.')
  await expect(question).toContainText('Open')
})

test('Ask GROS saves open-ended questions and reports an unavailable model honestly across refresh', async ({
  page
}, info) => {
  await newOwner(page, { prefix: 'gros', name: 'Assistant test studio' })
  await page.goto('/gros')
  await expect(
    page.getByRole('heading', { name: 'What can I help you do?' })
  ).toBeVisible()
  await expect(page.getByLabel('Chat name', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Campaign', { exact: true })).toHaveCount(0)
  await page
    .getByLabel('Your question', { exact: true })
    .fill('What was the LTV of the last two months?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page).toHaveURL(/\/gros\?chat=/)
  await expect(
    page.getByText(/AI assistant is not connected to a model yet/)
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Share chat', exact: true })
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByText(/AI assistant is not connected to a model yet/)
  ).toBeVisible()
  await page
    .getByLabel('Your question', { exact: true })
    .fill('Compare that with the previous period')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(
    page
      .getByRole('list', { name: 'Messages', exact: true })
      .getByText('Compare that with the previous period', { exact: true })
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
  await page.screenshot({
    path: `.audit/ask-gros-rich-${info.project.name}.png`,
    fullPage: true
  })
})

test('Ask GROS uploads a private CSV, saves it with a file-only question and retains the download after reload', async ({
  page
}) => {
  await newOwner(page, { prefix: 'gros-files', name: 'File test studio' })
  await page.goto('/gros')
  await expect(
    page.getByRole('button', { name: 'Workspace context', exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByText('Enter to send · Shift + Enter for a new line', {
      exact: true
    })
  ).toHaveCount(0)
  // Observe React handling input before assigning a file on the dev server.
  await page.getByLabel('Your question', { exact: true }).fill('Upload check')
  await expect(
    page.getByRole('button', { name: 'Send', exact: true })
  ).toBeEnabled()
  await page.getByLabel('Your question', { exact: true }).fill('')
  await page.getByLabel('Choose attachments', { exact: true }).setInputFiles({
    name: 'sample-sales.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'channel,revenue,orders\nemail,120,3\nsms,80,2\nemail,300,5\n'
    )
  })
  await expect(
    page.getByRole('list', { name: 'Attached files', exact: true })
  ).toContainText('sample-sales.csv')
  await expect(
    page.getByRole('button', { name: 'Send', exact: true })
  ).toBeEnabled()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page).toHaveURL(/\/gros\?chat=/)
  await expect(
    page.getByText(/AI assistant is not connected to a model yet/)
  ).toBeVisible()
  await page.reload()
  const link = page.getByRole('link', { name: 'sample-sales.csv', exact: true })
  await expect(link).toBeVisible()
  const href = await link.getAttribute('href')
  const response = await page.request.get(href!)
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('text/csv')
  expect(response.headers()['cache-control']).toContain('no-store')
  expect(await response.text()).toContain('email,300,5')
})
