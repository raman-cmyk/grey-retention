import { test, expect } from '@playwright/test'
import { newOwner } from './new-owner'

// UI-PLAN-b: "Plan next 15 days" on the sample store (fake AI), on the GROS
// Plan screen.
test('UI-PLAN-b owner plans the next 15 days, picks an offer and creates an email', async ({
  page
}, info) => {
  test.setTimeout(90_000)
  await newOwner(page, { prefix: 'plan', name: 'Plan studio' })
  // Home's top bar opens the plan, on a laptop and a phone alike.
  const menu = page.getByRole('navigation', { name: 'Main' })
  await menu.getByRole('link', { name: 'Campaigns', exact: true }).click()
  await expect(page).toHaveURL(/\/plan$/)
  await expect(
    page.getByRole('heading', { name: 'Campaigns', level: 1 })
  ).toBeVisible()
  await expect(
    menu.getByRole('link', { name: 'Campaigns', exact: true })
  ).toHaveAttribute('aria-current', 'page')

  await page.getByRole('link', { name: 'Existing strategy' }).click()

  // The preserved strategy builder.
  await expect(page.getByRole('heading', { name: 'No plan yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Plan next 15 days' }).click()

  // The store is read in the background; then the owner picks the offers.
  await expect(
    page.getByRole('heading', { name: 'Which offers should we run?' })
  ).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/BIGSALE40 is not offered/)).toBeVisible()
  await expect(page.getByText(/sample store/).first()).toBeVisible()

  // Ticks with "You choose" are refused, not silently dropped.
  await page.getByRole('checkbox', { name: /CANDLE10/ }).check()
  await page.getByRole('button', { name: 'Plan the 15 days' }).click()
  await expect(
    page.getByText(
      'You ticked offers: choose “Only the offers I tick”, or untick them.'
    )
  ).toBeVisible()
  await page.getByRole('checkbox', { name: /CANDLE10/ }).uncheck()

  // One offer, ticked.
  await page.getByRole('checkbox', { name: /WELCOME15/ }).check()
  await page.getByRole('radio', { name: 'Only the offers I tick' }).check()
  await page.getByRole('button', { name: 'Plan the 15 days' }).click()
  await expect(
    page.getByRole('heading', { name: 'Your next 15 days' })
  ).toBeVisible({ timeout: 30_000 })
  await expect(
    page.getByText(/the AI was not used for this plan/)
  ).toBeVisible()
  const emails = page.getByRole('list', { name: 'The emails' })
  expect(await emails.getByRole('listitem').count()).toBeGreaterThan(0)
  // Only the ticked offer runs.
  await expect(emails.getByText(/with CANDLE10/)).toHaveCount(0)
  if (process.env.PLAN_SHOT)
    await page.screenshot({
      path: `${process.env.PLAN_SHOT}/plan-${info.project.name}.png`,
      fullPage: true
    })

  // Create email on the next planned email builds it and puts it into
  // Klaviyo as a draft (the fake pusher: a sample draft, never In Klaviyo).
  // DST-002b: the owner asks to copy an inspiration email, on the first
  // designed email (the one with the choice), and creates that one.
  const designed = emails
    .getByRole('listitem')
    .filter({ has: page.getByRole('combobox') })
    .first()
  await designed
    .getByRole('combobox', { name: /^How to make / })
    .selectOption('copy')
  await designed.getByRole('button', { name: 'Create email' }).click()
  await expect(
    emails.getByText(/Sample draft, not in Klaviyo/).first()
  ).toBeVisible({ timeout: 30_000 })
  await emails.getByRole('link', { name: 'Open' }).first().click()
  await expect(page).toHaveURL(/\/plan\/email\/[0-9a-f-]{36}$/)
  // UI-EMAIL-b: the email's own page on the GROS screen.
  await expect(page.getByText(/this is a sample draft/)).toBeVisible()
  // DST-002b: the owner asked to copy; the page says why it was not.
  await expect(
    page.getByText(/so this email is designed from scratch/).first()
  ).toBeVisible()
  await expect(
    page.getByText(/The AI was not used for this email/).first()
  ).toBeVisible()
  await expect(page.getByText('Subject', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open in Klaviyo' })).toHaveCount(
    0
  )
  for (const view of ['Phone', 'Dark', 'Desktop']) {
    await page.getByRole('button', { name: view, exact: true }).first().click()
    await expect(
      page.locator(`iframe[title$=", ${view.toLowerCase()} view"]`).first()
    ).toBeVisible()
  }
  if (process.env.PLAN_SHOT)
    await page.screenshot({
      path: `${process.env.PLAN_SHOT}/email-${info.project.name}.png`,
      fullPage: true
    })
  // Another email id (another workspace's or none) is not found. The page
  // streams behind its loading screen, so the status is 200 and the GROS
  // not-found page (UI-404) is what shows.
  const emailUrl = page.url()
  await page.goto('/plan/email/00000000-0000-4000-8000-000000000000')
  await expect(
    page.getByRole('heading', { name: 'Page not found' })
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to Home' })).toBeVisible()
  await page.goto(emailUrl)
  await page.getByRole('link', { name: 'Back to the plan' }).click()
  await expect(page).toHaveURL(/\/plan$/)

  await page.getByRole('link', { name: 'Existing strategy' }).click()
  // Wait for the strategy page before reloading it (the link navigates in
  // the page; a reload too early reloads the Campaigns page).
  await expect(page).toHaveURL(/\/plan\/strategy$/)

  // Reloading keeps the plan; a new plan can start.
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Your next 15 days' })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Plan again' })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})
