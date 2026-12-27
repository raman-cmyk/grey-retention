import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { login } from './accounts'
import { newOwner } from './new-owner'
import { runReaders } from './readers'

// A made-up key in the private key's format: sample mode checks the format only.
const sampleKey = () =>
  `pk_${randomBytes(24).toString('base64url').replace(/[-_]/g, 'x').slice(0, 30)}`

const noSidewaysScroll = () =>
  document.documentElement.scrollWidth <= innerWidth

test('UI-ONBb a new owner saves the store and comes back to the step that is Now', async ({
  page,
  request
}) => {
  await newOwner(page, { prefix: 'setup', name: 'Setup studio' })
  await page.goto('/setup')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your store' })
  ).toBeVisible()
  await expect(page.getByLabel('Store name')).toHaveValue('Setup studio')
  const steps = page.getByRole('list', { name: 'Steps' })
  await expect(steps.getByRole('link')).toHaveCount(0)

  // A wrong website is said next to its field, and nothing is saved.
  await page.getByLabel('Website').fill('not a website')
  await page.getByRole('button', { name: 'Save store' }).click()
  await expect(page.getByLabel('Website')).toHaveAttribute(
    'aria-invalid',
    'true'
  )
  await expect(
    page.getByText('Enter your store’s website, like cedarlane.com.')
  ).toBeVisible()

  await page.getByLabel('Website').fill('https://www.setup-store.example/')
  await page.getByRole('button', { name: 'Save store' }).click()
  // UI-ONBc: the website is read first, so Brand waits and Klaviyo is Now.
  const klaviyo = page.getByRole('heading', {
    level: 1,
    name: 'Connect Klaviyo'
  })
  await expect(klaviyo).toBeVisible()

  // Coming back opens the step that is Now; a done step opens again.
  await page.reload()
  await expect(klaviyo).toBeVisible()
  await steps.getByRole('link', { name: /Store/ }).click()
  await expect(page.getByLabel('Website')).toHaveValue('setup-store.example')
  await page.goto('/setup?step=rivals')
  await expect(klaviyo).toBeVisible()

  // Store, and Brand waiting while the website is read, open again.
  await expect(steps.getByRole('link')).toHaveCount(2)
  expect(await page.evaluate(noSidewaysScroll)).toBe(true)
  await steps.getByRole('link', { name: /Brand.*Reading your website/ }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your brand' })
  ).toBeVisible()

  // The readers are queued, and Progress says so in words.
  const main = page.getByRole('main')
  await expect(
    main.getByRole('heading', { name: 'Reading your store' })
  ).toBeVisible()
  await expect(
    main.getByText('Reading your website', { exact: true })
  ).toBeVisible()
  await expect(main.getByText('Products')).toBeVisible()
  // Confirm brand waits for the website to be read; he can go on meanwhile.
  await expect(
    main.getByText(
      'Keep going while we read your website. You can confirm your brand when it’s ready.'
    )
  ).toBeVisible()
  await expect(
    main.getByRole('link', { name: 'Go on to Klaviyo' })
  ).toHaveAttribute('href', '/setup?step=klaviyo')
  await expect(page.getByRole('button', { name: 'Confirm brand' })).toHaveCount(
    0
  )
  await runReaders(request)
  // Read: Brand is Now again.
  await page.goto('/setup')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your brand' })
  ).toBeVisible()
  // How emails should sound and what to avoid (VISION's brand facts) are
  // asked here, optional, and kept.
  await page
    .getByLabel('How should your emails sound? (optional)')
    .fill('Warm and clear')
  await page
    .getByLabel('Anything we should avoid? (optional)')
    .fill('No medical claims')
  await page.getByRole('button', { name: 'Confirm brand' }).click()
  await expect(klaviyo).toBeFocused()
  await expect(steps.getByRole('link')).toHaveCount(2)
  await steps.getByRole('link', { name: /Brand/ }).click()
  await expect(
    page.getByLabel('How should your emails sound? (optional)')
  ).toHaveValue('Warm and clear')
  await expect(
    page.getByLabel('Anything we should avoid? (optional)')
  ).toHaveValue('No medical claims')
  await page.goto('/setup')

  // UI-ONBd: a wrong key is said under its field; the sample key connects.
  await page.getByLabel('Private API key').fill('not a key')
  await page.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    page.getByText('That is not a Klaviyo private API key', { exact: false })
  ).toBeVisible()
  await expect(page.getByLabel('Private API key')).toHaveValue('')
  await page.getByLabel('Private API key').fill(sampleKey())
  await page.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'What can GROS offer shoppers?'
    })
  ).toBeVisible()

  // POP-OFFER-202: the limits, an offer that is not a percent, and the one
  // new visitors get. A percent above the limit cannot be chosen.
  await page.getByLabel('Percent off', { exact: true }).fill('20')
  await page.getByLabel('Cost per order').fill('8')
  const add = page.getByRole('form', { name: 'Add an offer' })
  await page.getByRole('button', { name: 'Add an offer' }).click()
  await add.getByRole('textbox', { name: 'Percent off' }).fill('30')
  await add.getByLabel('Code', { exact: true }).fill('BIG30')
  await add.getByRole('button', { name: 'Add', exact: true }).click()
  const visitor = page.getByRole('combobox', { name: 'New visitor gets' })
  await expect(visitor.getByRole('option', { name: /30% off/ })).toBeDisabled()
  await page.getByRole('button', { name: 'Confirm offers' }).click()
  await expect(
    page.getByText('Choose what new visitors get, or No offer.')
  ).toBeVisible()
  await page.getByRole('button', { name: 'Add an offer' }).click()
  await add.getByText('Free gift', { exact: true }).click()
  await add.getByLabel('What shoppers see').fill('Free sample')
  await add.getByLabel('Code (optional)').fill('SAMPLE1')
  await add.getByLabel('Costs you per order').fill('3')
  await add.getByRole('button', { name: 'Add', exact: true }).click()
  // What was just added is chosen.
  await expect(visitor.locator('option:checked')).toContainText('Free sample')
  // Another group gets its own; a big cart needs its amount.
  await page.getByRole('button', { name: 'Add an offer' }).click()
  await add.getByRole('textbox', { name: 'Percent off' }).fill('15')
  await add.getByLabel('Code', { exact: true }).fill('CART15')
  await add.getByRole('button', { name: 'Add', exact: true }).click()
  await visitor.selectOption({ label: 'Free sample (SAMPLE1)' })
  await page
    .getByRole('combobox', { name: 'Big cart gets' })
    .selectOption({ label: '15% off (CART15)' })
  await page.getByLabel('Cart of at least').fill('80')
  await page.getByRole('button', { name: 'Confirm offers' }).click()
  // GROS-FOOTER-001: a social footer asks for a link; the choice is kept.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your email footer' })
  ).toBeVisible()
  await page.getByRole('radio', { name: 'Logo and social links' }).check()
  await page.getByRole('button', { name: 'Use this footer' }).click()
  await expect(
    page.getByText('Add a profile link for this footer', { exact: false })
  ).toBeVisible()
  await expect(
    page.getByRole('radio', { name: 'Logo and social links' })
  ).toBeChecked()
  expect(await page.evaluate(noSidewaysScroll)).toBe(true)
  await page
    .getByLabel('Social profile link (optional)')
    .fill('instagram.com/setupstore')
  await page.getByRole('button', { name: 'Use this footer' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your rivals' })
  ).toBeVisible()
  await expect(steps.getByRole('link')).toHaveCount(5)
  await steps.getByRole('link', { name: /Footer/ }).click()
  await expect(
    page.getByRole('radio', { name: 'Logo and social links' })
  ).toBeChecked()

  // Brand shows it, and edits it there.
  await page.goto('/brand?tab=offers')
  const gets = page.getByRole('region', { name: 'Who gets what' })
  await expect(gets).toContainText('Free sample')
  await expect(gets).toContainText('Code SAMPLE1')
  await expect(
    gets.getByRole('listitem').filter({ hasText: 'Big cart' })
  ).toContainText('Code CART15')
  await expect(
    gets.getByRole('listitem').filter({ hasText: 'About to leave' })
  ).toContainText('Same as new visitors')
  await page.getByRole('link', { name: 'Edit offers' }).click()
  await visitor.selectOption({ label: 'No offer' })
  await page.getByRole('button', { name: 'Confirm offers' }).click()
  await expect(gets).toContainText('No offer')
})

test('UI-ONBb staff see where setup is, with no buttons', async ({ page }) => {
  await login(page, 'staff')
  await page.goto('/setup?step=store')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Your store' })
  ).toBeVisible()
  await expect(
    page.getByText('Only the workspace owner can change this.')
  ).toBeVisible()
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0)
})
