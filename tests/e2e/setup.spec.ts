import { expect, test } from '@playwright/test'
import { login } from './accounts'
import { newOwner } from './new-owner'
import { runReaders } from './readers'
import { connectKlaviyo, seedProducts, setupTitle } from './setup-walk'

const noSidewaysScroll = () =>
  document.documentElement.scrollWidth <= innerWidth

test('UI-ONBb a new owner saves the store and comes back to the step that is Now', async ({
  page,
  request
}) => {
  // Ten steps, each with its own checks.
  test.setTimeout(120_000)
  const db = await newOwner(page, { prefix: 'setup', name: 'Setup studio' })
  await page.goto('/setup')
  await expect(setupTitle(page, 'Connect your store')).toBeVisible()
  await expect(page.getByLabel('Store name')).toHaveValue('Setup studio')
  const steps = page.getByRole('list', { name: 'Steps' })
  await expect(steps.getByRole('listitem')).toHaveCount(10)
  await expect(steps.getByRole('link')).toHaveCount(0)

  // A wrong website is said next to its field, and nothing is saved.
  const website = page.getByLabel('Your store’s address')
  await website.fill('not a website')
  await page.getByRole('button', { name: 'Save store' }).click()
  await expect(website).toHaveAttribute('aria-invalid', 'true')
  await expect(
    page.getByText('Enter your store’s website, like cedarlane.com.')
  ).toBeVisible()
  await website.fill('https://www.setup-store.example/')
  await page.getByRole('button', { name: 'Save store' }).click()
  await expect(page.getByText('setup-store.example')).toBeVisible()
  // A step ahead never opens.
  await page.goto('/setup?step=rivals')
  await expect(setupTitle(page, 'Connect your store')).toBeVisible()

  // A wrong key is said under its field; the sample key connects.
  await page.getByLabel('Private API key').fill('not a key')
  await page.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    page.getByText('That is not a Klaviyo private API key', { exact: false })
  ).toBeVisible()
  await expect(page.getByLabel('Private API key')).toHaveValue('')
  await connectKlaviyo(page)

  // Claude is optional, and never said to work before it did.
  await page.getByRole('link', { name: 'Connect Claude', exact: true }).click()
  await expect(setupTitle(page, 'Connect Claude')).toBeVisible()
  await expect(page.getByText('It works')).toHaveCount(0)
  await page.getByRole('link', { name: 'Study my brand' }).click()
  await expect(setupTitle(page, 'Studying your brand')).toBeVisible()
  await expect(
    page.getByRole('main').getByText('Reading your website', { exact: true })
  ).toBeVisible()

  await runReaders(request)
  await seedProducts(db)
  await page.goto('/setup')
  await expect(setupTitle(page, 'Your look')).toBeVisible()
  expect(await page.evaluate(noSidewaysScroll)).toBe(true)
  // GROS-FOOTER-001: a social footer asks for a link; the choice is kept.
  await page.getByText('Change footer').click()
  await page.getByRole('radio', { name: 'Logo and social links' }).check()
  await page.getByRole('button', { name: 'Use this footer' }).click()
  await expect(
    page.getByText('Add a profile link for this footer', { exact: false })
  ).toBeVisible()
  await page
    .getByLabel('Social profile link (optional)')
    .fill('instagram.com/setupstore')
  await page.getByRole('button', { name: 'Use this footer' }).click()
  await expect(
    page.getByRole('region', { name: 'Email footer' })
  ).toContainText('Chosen')
  await page.getByRole('button', { name: 'Looks right' }).click()

  // Products: one he never wants to see in an email, and back.
  await expect(setupTitle(page, 'Your products')).toBeFocused()
  const ready = page.getByRole('region', { name: 'Ready', exact: true })
  const never = page.getByRole('region', { name: 'Never promote' })
  const needs = page.getByRole('region', { name: 'Needs you' })
  await expect(needs).toContainText('Sold out. GROS waits until it’s back')
  await needs
    .getByRole('button', { name: 'Still promote it: Linen throw' })
    .click()
  await expect(ready).toContainText('Sold out. You still promote it')
  const product = 'Oak tray'
  await ready.getByRole('button', { name: `Never promote: ${product}` }).click()
  await expect(never).toContainText(product)
  await expect(never).toContainText('You said no')
  await never.getByRole('button', { name: /^Allow again/ }).click()
  await expect(ready).toContainText(product)
  await page.getByRole('button', { name: 'Looks right' }).click()

  // Customers: his own group is added, changed and removed.
  await expect(setupTitle(page, 'Who buys from you')).toBeVisible()
  const who = page.getByRole('region', { name: 'Who they are' })
  await who.getByText('Add a group').click()
  await who.getByLabel('Who are they?').last().fill('New parents')
  await who.getByRole('button', { name: /^Add:/ }).click()
  await expect(who).toContainText('New parents')
  await who.getByRole('button', { name: 'Not them: New parents' }).click()
  await expect(who).not.toContainText('New parents')
  await page.getByRole('button', { name: 'Looks right' }).click()

  await expect(setupTitle(page, 'Why people buy')).toBeVisible()
  await page.getByRole('button', { name: 'Skip for now' }).click()

  // Words: the example letter follows each choice, and all are kept.
  await expect(setupTitle(page, 'How you sound')).toBeVisible()
  const letter = page.getByRole('group', { name: 'Example text email' })
  await expect(letter).toContainText('P.S.')
  // Each writing style opens, and is picked there (COPY-STYLE-001).
  await page.getByRole('button', { name: 'See examples: Plain' }).click()
  const style = page.getByRole('dialog')
  await expect(style.getByRole('article')).toContainText(
    'We make wool blankets'
  )
  await style.getByRole('radio', { name: 'Offer' }).check()
  await style.getByRole('button', { name: 'Next: Warm' }).click()
  await expect(style.getByRole('article')).toContainText('with a thank-you')
  await style.getByRole('button', { name: 'Use this style' }).click()
  await expect(page.getByRole('radio', { name: /^Warm/ })).toBeChecked()
  await page.getByRole('radio', { name: 'The team' }).check()
  await page.getByRole('radio', { name: 'Button' }).check()
  await page.getByRole('checkbox', { name: 'P.S. line' }).uncheck()
  await expect(letter).toContainText('Take a look')
  await expect(letter).toContainText('The Setup studio team')
  await expect(letter).not.toContainText('P.S.')
  await page.getByText('Add something to avoid').click()
  await page
    .getByLabel('Words and topics GROS never uses')
    .fill('No medical claims')
  await page.getByRole('button', { name: 'Looks right' }).click()

  // Growth: always ten emails; offers alone cannot be the plan.
  await expect(setupTitle(page, 'Where is your brand going?')).toBeVisible()
  await page.getByRole('checkbox', { name: /^Offers/ }).check()
  const mix = page.getByRole('region', { name: 'Your mix' })
  await expect(mix.getByRole('status')).toHaveText(['3', '4', '3'])
  await mix.getByRole('button', { name: 'More emails for Offers' }).click()
  await expect(mix.getByRole('status')).toHaveText(['4', '3', '3'])
  await expect(
    mix.getByRole('button', { name: 'More emails for Offers' })
  ).toBeDisabled()
  await page.getByRole('radio', { name: 'New customers' }).check()
  await page.getByRole('radio', { name: /^Add more offers/ }).check()
  expect(await page.evaluate(noSidewaysScroll)).toBe(true)
  await page.getByRole('button', { name: 'Set my direction' }).click()
  await expect(setupTitle(page, 'What can GROS offer?')).toBeVisible()
  // Both are as he left them.
  await steps.getByRole('link', { name: /Words/ }).click()
  await expect(page.getByRole('radio', { name: /Warm/ })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Button' })).toBeChecked()
  await expect(
    page.getByRole('checkbox', { name: 'P.S. line' })
  ).not.toBeChecked()
  await steps.getByRole('link', { name: /Growth/ }).click()
  await expect(mix.getByRole('status')).toHaveText(['4', '3', '3'])
  await page.goto('/setup')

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
  await expect(setupTitle(page, 'Your rivals')).toBeVisible()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(setupTitle(page, 'Final check')).toBeVisible()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(setupTitle(page, 'GROS is ready')).toBeVisible()
  expect(await page.evaluate(noSidewaysScroll)).toBe(true)

  // Brand shows it, and edits it there.
  await page.goto('/brand/offers')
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
  await expect(setupTitle(page, 'Connect your store')).toBeVisible()
  await expect(
    page.getByText('Only the workspace owner can change this.')
  ).toBeVisible()
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0)
})
