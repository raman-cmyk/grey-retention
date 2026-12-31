import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { login } from './accounts'

// POP-001: the popup library. The admin adds a style, the owner makes it
// theirs, staff only look, another workspace sees nothing, and the storefront
// API answers without a session. Later steps use what earlier ones made.
test.describe.configure({ mode: 'serial' })

const run = randomUUID().slice(0, 6)
const templateTitle = `E2E style ${run}`
const popupName = `Popup e2e ${run}`
const headline = `Hello from e2e ${run}`
let popupUrl = ''

const goodHtml = '<div class="hello">Hello</div>'
const badHtml =
  '<div class="hello" onclick="x()">Hello</div><script>alert(1)</script>'
const css = '.hello{color:#0b7a3b}'

/** The live preview's frame: the one next to the Preview size toggle. */
/** Display settings open from Details (POP-UX-201). */
async function openDisplay(page: Page) {
  const details = page.getByRole('button', { name: /^Details/ })
  if ((await details.getAttribute('aria-expanded')) !== 'true')
    await details.click()
  await page.getByRole('button', { name: /^When: / }).click()
}

const popupPath = /\/popups\/[0-9a-f-]{36}$/
/** "Save for later" keeps the draft and goes back to Popups. */
async function saveForLater(page: Page) {
  await page.getByRole('button', { name: 'Save for later' }).click()
  await expect(page).toHaveURL(/\/popups$/, { timeout: 20_000 })
}
const saved = (page: Page) =>
  expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0)

const previewFrame = (page: Page) =>
  page
    .getByRole('group', { name: 'Preview size' })
    .locator('xpath=..')
    .locator('iframe')

test('POP-001 admin checks, saves, publishes, archives and restores a template', async ({
  page
}) => {
  await login(page, 'admin')
  await page.goto('/admin/popups')
  const templates = page.getByRole('list', { name: 'Popup templates' })
  const nine = templates
    .getByRole('listitem')
    .filter({ hasText: 'Nine-card reveal' })
  await expect(nine).toBeVisible()
  // Only a design stores cannot see carries its state (POP-LIB-100).
  await expect(nine).not.toContainText('Draft')
  await nine.scrollIntoViewIfNeeded()
  await expect(nine.locator('iframe')).toBeVisible()

  // Blocked markup: the check lists errors and nothing can be saved.
  await page.goto('/admin/popups/new')
  await page.getByLabel('Title', { exact: true }).fill(templateTitle)
  await page.getByLabel('HTML', { exact: true }).fill(badHtml)
  await page.getByLabel('CSS', { exact: true }).fill(css)
  const check = page.getByRole('button', { name: 'Check and preview' })
  await check.click()
  const found = page.getByRole('list', { name: 'What the check found' })
  await expect(found).toBeVisible()
  await expect(
    found.getByRole('listitem').filter({ hasText: 'Scripts are not supported' })
  ).toContainText('Error:')
  await expect(
    found.getByRole('listitem').filter({ hasText: 'Event handlers' })
  ).toContainText('Error:')
  const save = page.getByRole('button', { name: 'Save the template' })
  await expect(save).toBeDisabled()
  await expect(page.getByText('Fix the errors above first.')).toBeVisible()

  // Clean markup: the check passes, the preview shows, and the save lands
  // on the template's page as version 1.
  await page.getByLabel('HTML', { exact: true }).fill(goodHtml)
  await expect(save).toBeDisabled()
  await check.click()
  await expect(
    page.getByText('No game: the signup form shows straight away')
  ).toBeVisible()
  await expect(
    found.getByRole('listitem').filter({ hasText: 'Error:' })
  ).toHaveCount(0)
  const preview = page.locator('iframe[title="Template preview"]')
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page).toHaveURL(/\/admin\/popups\/[0-9a-f-]{36}\?saved=1$/, {
    timeout: 20_000
  })
  const versions = page.getByRole('list', { name: 'Saved versions' })
  await expect(versions.getByText(/^Version 1/)).toBeVisible()
  await expect(
    page.getByText('Not published: brand owners do not see this style yet.')
  ).toBeVisible()

  // Publish version 1, archive, restore: the status text follows.
  await page.getByRole('button', { name: 'Publish version 1' }).click()
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Version 1 is published' })
      .first()
  ).toBeVisible()
  await expect(page.getByText(/Brand owners get version 1/)).toBeVisible()
  await expect(versions).toContainText('Version 1 · Live for brand owners')
  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Archived.' }).first()
  ).toBeVisible()
  await expect(
    page.getByText(/Archived: brand owners do not see this style/)
  ).toBeVisible()
  const restore = page.getByRole('button', { name: 'Restore', exact: true })
  await expect(restore).toBeVisible()
  await restore.click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Restored' }).first()
  ).toBeVisible()
  await expect(page.getByText(/Brand owners get version 1/)).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Archive', exact: true })
  ).toBeVisible()
  await page.goto('/admin/popups')
  const mine = templates
    .getByRole('listitem')
    .filter({ hasText: templateTitle })
  await expect(mine).toBeVisible()
  await expect(mine).not.toContainText('Archived')
})

test('POP-LIB-100 every style shows in the admin and to a store', async ({
  page
}) => {
  await login(page, 'admin')
  await page.goto('/admin/popups')
  await page.getByRole('button', { name: /^Games \d+$/ }).click()
  const library = page.getByRole('list', { name: 'Popup templates' })
  const claw = library.getByRole('listitem').filter({ hasText: 'Claw machine' })
  await claw.scrollIntoViewIfNeeded()
  await expect(claw.locator('iframe')).toHaveAttribute('srcdoc', /Grab a prize/)

  await login(page, 'owner')
  await page.goto('/popups/new')
  const shown = page.getByRole('list', { name: 'Popup styles' })
  for (const [tab, title] of [
    ['Games', 'Claw machine'],
    ['Questions', 'Birthday club'],
    ['Simple', 'Full-screen welcome']
  ] as const) {
    await page.getByRole('button', { name: tab, exact: true }).click()
    await expect(
      shown.getByRole('button', { name: title, exact: true })
    ).toBeVisible()
  }
})

test('POP-002 admin adds an uploaded design directly to the library', async ({
  page
}) => {
  await login(page, 'admin')
  await page.goto('/admin/popups/new')
  await page.getByLabel('Title', { exact: true }).fill(`Library ${run}`)
  await page.getByLabel('Upload an HTML file').setInputFiles({
    name: 'popup.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<section class="split"><h1>Original offer</h1><img class="photo" src="https://reference.example/picture.png" alt=""></section><style>.split{display:grid;grid-template-columns:1fr 1fr;background:#123456}</style>'
    )
  })
  await page.getByRole('button', { name: 'Check and preview' }).click()
  await expect(page.locator('iframe[title="Template preview"]')).toBeVisible()
  await page.getByRole('button', { name: 'Add to popup library' }).click()
  await expect(page).toHaveURL(/\/admin\/popups\/[0-9a-f-]{36}\?saved=1$/)
  await expect(page.getByText(/Brand owners get version 1/)).toBeVisible()
  await login(page, 'owner')
  // Popups shows the first four designs; step 1 shows every one.
  await page.goto('/popups/new')
  const card = page
    .getByRole('list', { name: 'Popup styles' })
    .getByRole('listitem')
    .filter({ hasText: `Library ${run}` })
  // The library card is the uploaded layout filled with the brand's look,
  // drawn by the same builder as the owner's own popups.
  await expect(card.locator('iframe')).toHaveAttribute(
    'srcdoc',
    /grid-template-columns: 1fr 1fr/
  )
  await expect(card.locator('iframe')).toHaveAttribute('srcdoc', /<script>/)
  await expect(card.locator('iframe')).not.toHaveAttribute(
    'srcdoc',
    /Original offer/
  )
  await card.getByRole('button').click()
  await expect(card.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Use this popup' }).click()
  // POP-UX-201: "Use this" lands on step 2, the popup itself.
  await expect(page).toHaveURL(popupPath, { timeout: 20_000 })
  // Sample Klaviyo data: the check says to connect it, and Go live waits.
  const made = new URL(page.url()).pathname
  await page.goto(`${made}/ready`)
  await expect(
    page.getByRole('heading', { name: 'Check before going live', exact: true })
  ).toBeVisible()
  await expect(
    page
      .getByText(/^(Klaviyo is )?not connected\.?$/i)
      .filter({ visible: true })
  ).toHaveCount(1)
  // Who sees it is chosen here and kept (POP-VISIT-302).
  const cameBack = page.getByRole('checkbox', { name: 'Came back' })
  await cameBack.click()
  await expect(cameBack).toBeEnabled()
  await page.reload()
  await expect(cameBack).not.toBeChecked()
  await cameBack.click()
  await expect(cameBack).toBeEnabled()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'Sign-ups need your Klaviyo' })
      .getByRole('link', { name: 'Connect', exact: true })
  ).toHaveAttribute('href', '/settings?section=connections')
  await page.getByRole('button', { name: 'Not now', exact: true }).click()
  await expect(page.getByRole('button', { name: /to go live$/ })).toBeDisabled({
    timeout: 15_000
  })
  await page.getByRole('link', { name: 'Close', exact: true }).click()
  await expect(page).toHaveURL(popupPath)
  const frame = previewFrame(page)
  await expect(frame).toHaveAttribute(
    'srcdoc',
    /grid-template-columns: 1fr 1fr/
  )
  await expect(frame).not.toHaveAttribute('srcdoc', /Original offer/)
  await expect(frame).not.toHaveAttribute('srcdoc', /reference.example/)
  await expect(
    page.getByRole('button', { name: 'Review & publish', exact: true })
  ).toHaveCount(0)
  await page.getByRole('tab', { name: /^(Your code|Thanks)$/ }).click()
  await expect(
    page
      .getByRole('main')
      .frameLocator('iframe[title$=" preview"]')
      .locator('.gros-root')
  ).toHaveAttribute('data-step', 'success')
  await page.getByRole('tab', { name: 'Email', exact: true }).click()
  await expect(
    page
      .getByRole('main')
      .frameLocator('iframe[title$=" preview"]')
      .locator('.gros-root')
  ).toHaveAttribute('data-step', 'signup')
  await page.reload()
  await expect(frame).not.toHaveAttribute('srcdoc', /Original offer/)
})

test('POP-001 the owner previews a style, makes it theirs and edits it', async ({
  page
}) => {
  // This journey includes two viewports, the visitor flow and recovery navigation.
  test.setTimeout(90_000)
  await login(page, 'owner')
  const styles = page.getByRole('list', { name: 'Popup styles' })
  // The style the admin published in the step before is offered too.
  await page.goto('/popups/new')
  await expect(
    styles.getByRole('listitem').filter({ hasText: templateTitle })
  ).toBeVisible()
  const nine = styles
    .getByRole('listitem')
    .filter({ hasText: 'Nine-card reveal' })
  await expect(nine).toBeVisible()

  // Each style is a live picture in a scripts-only sandbox.
  await expect(nine.locator('iframe')).toHaveAttribute(
    'sandbox',
    'allow-scripts'
  )

  // The game is recommended when the store has a discount code.
  await expect(nine).toContainText('Most sign-ups for discount offers')
  await nine.getByRole('button').click()
  await page.getByRole('button', { name: 'Use this popup' }).click()
  await expect(page).toHaveURL(popupPath, { timeout: 20_000 })
  popupUrl = new URL(page.url()).pathname
  // GROS named it and set it up.
  await expect(page.getByLabel('Popup name')).toHaveValue(
    / · Card game · [A-Z][a-z]{2} \d{4}$/
  )
  await expect(page.getByText('Want to change anything?')).toBeVisible()
  await expect(
    page.getByText(/^Your popup is ready\.|before it can go live/)
  ).toBeVisible()
  // The check opens it on a laptop and a phone and measures both.
  await page.goto(`${popupUrl}/ready`)
  await expect(page.locator('iframe[title$=" on a laptop"]')).toHaveAttribute(
    'sandbox',
    'allow-scripts'
  )
  await expect(page.locator('iframe[title$=" on a phone"]')).toBeVisible()
  await expect(page.getByRole('heading', { name: /to fix$/ })).toBeVisible({
    timeout: 15_000
  })
  await page.goto(popupUrl)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()

  // Rename it and change the headline; both survive a reload, and the
  // headline then says it was edited by the owner.
  const nameBox = await page.getByLabel('Popup name').boundingBox()
  expect(nameBox?.width).toBeGreaterThan(120)
  await page.getByLabel('Popup name').fill(popupName)
  const headlineField = page.getByLabel('Headline', { exact: true })
  await headlineField.fill(headline)
  await openDisplay(page)
  await page.getByRole('radio', { name: 'Automatic', exact: true }).check()
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible()
  await saveForLater(page)
  await page.goto(popupUrl)
  await expect(page.getByLabel('Popup name')).toHaveValue(popupName)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  await expect(headlineField).toBeVisible()
  await expect(headlineField).toHaveValue(headline)
  await expect(headlineField).toHaveAccessibleDescription('Edited by you')
  await openDisplay(page)
  await expect(
    page.getByRole('radio', { name: 'Automatic', exact: true })
  ).toBeChecked()
  await page.getByRole('radio', { name: 'Manual', exact: true }).check()
  await expect(page.getByLabel('Shows after (seconds)')).toHaveValue('5')

  // No teaser remains a saved owner choice in either display mode.
  await page
    .getByRole('combobox', { name: 'Teaser', exact: true })
    .selectOption('none')
  await expect(
    page.getByRole('tab', { name: 'Button', exact: true })
  ).toHaveCount(0)
  await expect(page.getByLabel('Teaser text')).toHaveCount(0)
  await saveForLater(page)
  await page.goto(popupUrl)
  await openDisplay(page)
  await expect(
    page.getByRole('combobox', { name: 'Teaser', exact: true })
  ).toHaveValue('none')
  await expect(
    page.getByRole('tab', { name: 'Button', exact: true })
  ).toHaveCount(0)
  await page.getByRole('radio', { name: 'Automatic', exact: true }).check()
  await expect(
    page.getByRole('combobox', { name: 'Teaser', exact: true })
  ).toHaveValue('none')

  // The preview runs in a scripts-only sandbox, at both sizes.
  const sizes = page.getByRole('group', { name: 'Preview size' })
  const frame = previewFrame(page)
  await expect(frame).toHaveAttribute('title', `${popupName} preview`)
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  await sizes.getByRole('button', { name: 'Mobile' }).click()
  await expect(sizes.getByRole('button', { name: 'Mobile' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  await sizes.getByRole('button', { name: 'Desktop' }).click()
  await expect(sizes.getByRole('button', { name: 'Desktop' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(frame).toBeVisible()
  const preview = page.getByRole('region', { name: 'Popup preview' })
  const previewBox = await preview.boundingBox()
  const workspaceBox = await preview.locator('xpath=..').boundingBox()
  expect(previewBox).not.toBeNull()
  expect(workspaceBox).not.toBeNull()
  expect(previewBox!.y + previewBox!.height).toBeLessThanOrEqual(
    workspaceBox!.y + workspaceBox!.height + 1
  )

  // Natural runtime navigation must update the editor without rebuilding
  // the frame or sending an instruction that restarts the visitor flow.
  await page.getByRole('tab', { name: 'Game', exact: true }).click()
  const visitor = page
    .getByRole('main')
    .frameLocator(`iframe[title="${popupName} preview"]`)
  for (const card of [1, 2, 3])
    await visitor
      .getByRole('button', {
        name: `Card ${card} of 9, face down`,
        exact: true
      })
      .click()
  await expect(visitor.locator('.gros-live')).toContainText(
    'All 3 cards turned over.'
  )
  await expect(visitor.locator('.gros-live')).not.toContainText(
    'Your reward: Your reward:'
  )
  await visitor.getByRole('button', { name: 'Claim my reward' }).click()
  await expect(
    page.getByRole('tab', { name: 'Email', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  await visitor
    .getByRole('textbox', { name: 'Email address' })
    .fill('preview@example.com')
  await visitor.getByRole('button', { name: 'Sign me up' }).click()
  await expect(
    page.getByRole('tab', { name: /^(Your code|Thanks)$/ })
  ).toHaveAttribute('aria-selected', 'true')
  await expect(visitor.locator('.gros-live')).toHaveText('')
  // Leaving with unsaved edits asks first: Keep editing stays put.
  const yourPopup = page
    .getByRole('table', { name: 'Your popups' })
    .getByRole('row')
    .filter({ hasText: popupName })
  const leave = page.getByRole('dialog', { name: 'Save your changes?' })
  await page.getByLabel('Popup name').fill(`${popupName} unsaved`)
  await page.getByRole('link', { name: 'Close', exact: true }).click()
  await expect(leave).toBeVisible()
  await leave.getByRole('button', { name: 'Keep editing' }).click()
  await expect(leave).toHaveCount(0)
  await expect(page.getByLabel('Popup name')).toHaveValue(
    `${popupName} unsaved`
  )

  // The browser's own "Leave site?" really leaves once accepted, and the tab
  // keeps a backup of the unsaved work for the next visit.
  page.once('dialog', (dialog) => void dialog.accept())
  await page.goto('/popups')
  await expect(page).toHaveURL(/\/popups$/)
  await expect(yourPopup).toBeVisible()
  await page.goto(popupUrl)
  await expect(page.getByLabel('Popup name')).toHaveValue(
    `${popupName} unsaved`
  )
  await expect(
    page.getByText(/Restored your unsaved changes from this tab/)
  ).toBeVisible()

  // Discard leaves and throws the edits and their backup away.
  await page.getByRole('link', { name: 'Close', exact: true }).click()
  await leave.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL(/\/popups$/)
  await page.goto(popupUrl)
  await expect(page.getByLabel('Popup name')).toHaveValue(popupName)
  await saved(page)

  // Looking at another step never counts as an edit.
  await page.getByRole('tab', { name: 'Email', exact: true }).click()
  await saved(page)
  await page.getByRole('link', { name: 'Close', exact: true }).click()
  await expect(page).toHaveURL(/\/popups$/)
  await expect(leave).toHaveCount(0)
})

test('POP-001 staff see the popup but cannot make or change one', async ({
  page
}) => {
  await login(page, 'staff')
  await page.goto('/popups')
  const row = page
    .getByRole('table', { name: 'Your popups' })
    .getByRole('row')
    .filter({ hasText: popupName })
  await expect(row).toBeVisible()
  await expect(row.getByRole('link')).toBeVisible()
  await expect(page.getByLabel('Describe your popup')).toHaveCount(0)
  for (const card of await page
    .getByRole('button', { name: /^Use this/ })
    .all())
    await expect(card).toBeDisabled()
  await expect(
    page.getByRole('list', { name: 'Popup styles' }).getByRole('listitem')
  ).not.toHaveCount(0)

  await page.goto(popupUrl)
  await expect(page.getByLabel('Popup name')).toHaveValue(popupName)
  await expect(page.getByLabel('Popup name')).toBeDisabled()
  await expect(page.getByText('View only', { exact: true })).toBeVisible()
  for (const name of ['Save for later', 'Go live', 'More actions', 'Restore'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await expect(page.getByRole('switch', { name: 'Live' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  await expect(page.getByLabel('Headline', { exact: true })).toBeDisabled()
  await openDisplay(page)
  await page.getByRole('button', { name: 'Publishing setup' }).click()
  await expect(
    page.getByLabel('Websites allowed to show it (one per line)')
  ).toBeDisabled()
  await expect(previewFrame(page)).toBeVisible()
})

test('POP-001 another workspace sees none of it', async ({ page }) => {
  await login(page, 'other')
  await page.goto('/popups')
  await expect(
    page.getByRole('heading', { name: 'What popup are we building today?' })
  ).toBeVisible()
  await expect(page.getByRole('table', { name: 'Your popups' })).toHaveCount(0)
  await expect(page.getByText(popupName)).toHaveCount(0)
  await page.goto(popupUrl)
  await expect(
    page.getByRole('heading', { name: 'Page not found', exact: true })
  ).toBeVisible()
  await expect(page.getByLabel('Popup name')).toHaveCount(0)
  await expect(page.getByText(popupName)).toHaveCount(0)
})

test('POP-001 the storefront API serves the loader and hides unknown popups', async ({
  page
}) => {
  const embed = await page.request.get('/api/popups/v1/embed')
  expect(embed.status()).toBe(200)
  expect(embed.headers()['content-type']).toContain('javascript')
  expect(await embed.text()).toContain('data-gros-popup')
  const config = await page.request.get(
    `/api/popups/v1/gp_${'0'.repeat(32)}/config`,
    { headers: { origin: 'https://shop.example' } }
  )
  expect(config.status()).toBe(404)
  // POP-AUTO-102: one line per store; an unknown store gets nothing.
  const store = await page.request.get(
    `/api/popups/v1/store/gs_${'0'.repeat(32)}/config`,
    { headers: { origin: 'https://shop.example' } }
  )
  expect(store.status()).toBe(404)
  expect(await embed.text()).toContain('data-gros-store')
})

test('POP-FROM-001 the owner opens "Seen one you like?" from the popup library', async ({
  page
}) => {
  await login(page, 'owner')
  await page.goto('/popups/new')
  await page.getByRole('link', { name: /Seen one you like\?/ }).click()
  await expect(page).toHaveURL(/\/popups\/new\/from$/)
  await expect(
    page.getByRole('heading', { name: 'Seen one you like?' })
  ).toBeVisible()
  const make = page.getByRole('button', { name: 'Make it mine' })
  await expect(make).toBeDisabled()
  await page.getByLabel(/Or paste a link/).fill('https://design.example.com/a')
  await make.click()
  // Tests run without a real AI: the window says so and nothing is made.
  await expect(page.getByText(/cannot look at pictures yet/)).toBeVisible()
  await expect(page).toHaveURL(/\/popups\/new\/from$/)
})
