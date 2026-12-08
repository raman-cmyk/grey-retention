import { randomBytes } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { login } from './accounts'
import { runWorkspaceJobs } from './jobs'
import { newOwner } from './new-owner'

/** A sample brand's website, unique to the run (letters only). */
const sampleDomain = (name: string) =>
  `${name}-${randomBytes(4)
    .toString('hex')
    .replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!)}.example`

/**
 * Fits a phone: no sideways scroll, every control on the page at least
 * 44 px tall and inside the screen's width, and no words cut short.
 */
async function fitsPhone(page: Page) {
  const found = await page.evaluate(() => ({
    sideways: document.documentElement.scrollWidth > innerWidth,
    small: [...document.querySelectorAll<HTMLElement>('a, button, input')]
      .filter((el) => {
        const box = el.getBoundingClientRect()
        if (box.width === 0 || el.closest('.sr-only')) return false
        // INS-BRK-001: a card slid out of a brand's row is reached with
        // its arrows, not by the page's width.
        const row = el.closest('ul')
        if (row && row.scrollWidth > row.clientWidth) {
          const view = row.getBoundingClientRect()
          if (box.left >= view.right || box.right <= view.left) return false
        }
        return box.height < 44 || box.right > innerWidth
      })
      .map((el) => el.textContent?.trim() || el.getAttribute('aria-label')),
    cut: [...document.querySelectorAll<HTMLElement>('main *')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .filter((el) => getComputedStyle(el).textOverflow === 'ellipsis')
      .map((el) => el.textContent)
  }))
  expect(found).toEqual({ sideways: false, small: [], cut: [] })
}

test('UI-INSa owner follows a brand, sees its emails, builds from one and stops', async ({
  page
}) => {
  test.setTimeout(90_000)
  await newOwner(page, { prefix: 'inspire', name: 'Competitors studio' })
  // The top bar's Competitors link opens the new screen (UI-BRAND-2: Brand
  // assets is a page under Brand now).
  await page.goto('/brand/assets')
  await expect(page.locator('a[href="/inspiration"]').first()).toBeAttached()
  // The old address still opens it.
  await page.goto('/library/inspirations')
  await expect(page).toHaveURL(/\/inspiration$/)
  await expect(page).toHaveTitle(/Competitors/)
  await expect(
    page.getByRole('heading', { name: 'Competitors', level: 1 })
  ).toBeVisible()
  await expect(
    page.getByRole('dialog', { name: 'Manage brands' })
  ).not.toBeVisible()
  await expect(page.getByText('Find your next email idea')).toHaveCount(0)
  await page.getByRole('button', { name: /^Manage brands,/ }).click()
  await expect(
    page.getByRole('region', { name: 'Brands like yours' })
  ).toHaveCount(0)
  const followed = page.getByRole('region', { name: 'Brands you follow' })
  await expect(followed.getByText('No brands followed yet.')).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Latest emails' })
      .getByText(/No emails yet/)
  ).toBeVisible()

  // A real website is refused in this sample workspace; the text stays.
  const field = page.getByLabel('Brand website', { exact: true })
  await field.fill('brand.com')
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await expect(
    page.getByText(
      /only sample brands, whose websites end in \.example, for example/
    )
  ).toBeVisible()
  await expect(field).toHaveValue('brand.com')

  const domain = sampleDomain('northwind')
  await field.fill(`https://www.${domain}/`)
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await expect(page.getByText(`Following ${domain}.`)).toBeVisible()
  const brands = followed.getByRole('list', { name: 'Brands you follow' })
  // The row's title is the brand's website (its details then leave it out).
  await expect(brands.getByText(domain, { exact: true })).toBeVisible()

  // The sample capture brings 10 sample emails (the scheduled worker does
  // this in the app; here the local fixture dispatch runs it now).
  await runWorkspaceJobs(page)
  await page.goto('/inspiration')
  const report = page.getByRole('region', { name: domain, exact: true })
  await report
    .getByRole('button', { name: `Write report now: ${domain}` })
    .click()
  await expect(
    report.getByRole('region', { name: 'Sending patterns' }).getByRole('term')
  ).toHaveCount(4, { timeout: 30_000 })
  await expect(report.getByText('Working…', { exact: true })).toHaveCount(0)
  await expect(report.getByText(/No available emails/)).toHaveCount(0)
  // A repeated click keeps the existing report available and incurs no new AI work.
  await report.getByRole('button', { name: `Update report: ${domain}` }).click()
  await expect(report.getByText(/It is up to date/)).toBeAttached()
  await expect(
    report.getByRole('region', { name: 'Sending patterns' }).getByRole('term')
  ).toHaveCount(4)
  await page.getByRole('button', { name: /^Manage brands,/ }).click()
  await expect(brands.getByText(/10 emails/)).toBeVisible()
  const emails = page
    .getByRole('region', { name: 'Latest emails' })
    .getByRole('listitem')
  await expect(emails).toHaveCount(10)
  await expect(emails.first()).toContainText('Sample')
  await expect(
    emails.first().getByRole('link', { name: 'Use this design' })
  ).toHaveAttribute('href', /^\/inspiration\/use\?reference=/)

  // Discovery stays in the collection: search, recover, inspect and return.
  await page.getByRole('button', { name: 'Close brand manager' }).click()
  await page.getByRole('searchbox').fill('no-matching-campaign-idea')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(/q=no-matching-campaign-idea/)
  await expect(
    page.getByRole('heading', { name: 'No matching emails' })
  ).toBeVisible()
  await page
    .getByRole('link', { name: 'Clear filters', exact: true })
    .first()
    .click()
  await expect(emails).toHaveCount(10)
  await page
    .getByRole('combobox', { name: 'Brand', exact: true })
    .selectOption(domain)
  await expect(page).toHaveURL(/brand=/)
  await expect(
    page.getByRole('combobox', { name: 'Brand', exact: true })
  ).toHaveValue(domain)
  await page.getByRole('link', { name: 'Clear filters', exact: true }).click()
  await expect(page).toHaveURL(/\/inspiration$/)
  await emails
    .first()
    .getByRole('button', { name: /^View full email:/ })
    .click()
  const viewer = page.getByRole('dialog')
  await expect(viewer).toBeVisible()
  await expect(
    viewer.getByRole('link', { name: 'Use this design' })
  ).toBeVisible()
  await viewer.getByRole('button', { name: 'Phone preview' }).click()
  await expect(
    viewer.getByRole('button', { name: 'Phone preview' })
  ).toHaveAttribute('aria-pressed', 'true')
  await viewer.getByRole('button', { name: 'Next email' }).click()
  await expect(viewer.getByText('2 of 10', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).not.toBeVisible()
  await page.getByRole('button', { name: /^Manage brands,/ }).click()

  // Stop: its emails leave the library.
  await brands.getByRole('button', { name: /^Unfollow:/ }).click()
  await expect(followed.getByText('No brands followed yet.')).toBeVisible()
  // The answer stays in the card after the row has gone (UI-INSb review).
  await expect(
    followed.getByText(
      `Stopped following ${domain}. Its emails left your library.`
    )
  ).toBeVisible()
  await page.reload()
  await expect(
    page
      .getByRole('region', { name: 'Latest emails' })
      .getByText(/No emails yet/)
  ).toBeVisible()
})

test('UI-INSa staff see Competitors but cannot follow, stop, hide or build', async ({
  page
}, info) => {
  test.skip(
    info.project.name.startsWith('mobile'),
    'Role check; one layout is enough'
  )
  await login(page, 'staff')
  await page.goto('/inspiration')
  await page.getByRole('button', { name: /^Manage brands,/ }).click()
  await expect(
    page.getByRole('heading', { name: 'Competitors', level: 1 })
  ).toBeVisible()
  await expect(page.getByLabel('Brand website', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Unfollow:/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Hide' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Use this design' })).toHaveCount(
    0
  )
})

test('UI-INSa Competitors fits 375px: empty, then a followed brand and its emails', async ({
  page
}, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'Sets its own viewport')
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 375, height: 812 })
  await newOwner(page, {
    prefix: 'inspire-phone',
    name: 'Competitors phone studio'
  })
  await page.goto('/inspiration')
  await page.getByRole('button', { name: /^Manage brands,/ }).click()
  const followed = page.getByRole('region', { name: 'Brands you follow' })
  const latest = page.getByRole('region', { name: 'Latest emails' })
  await expect(followed.getByText('No brands followed yet.')).toBeVisible()
  await expect(latest.getByText(/No emails yet/)).toBeVisible()
  // A whole website fits the field: on a phone Follow goes under it.
  const field = page.getByLabel('Brand website', { exact: true })
  const follow = page.getByRole('button', { name: 'Follow', exact: true })
  const fieldBox = (await field.boundingBox())!
  expect((await follow.boundingBox())!.y).toBeGreaterThanOrEqual(
    fieldBox.y + fieldBox.height
  )
  await fitsPhone(page)

  // A brand with a long website, and its 10 sample emails.
  const domain = sampleDomain('northwind-outdoor-supply-company')
  await field.fill(domain)
  await follow.click()
  await expect(page.getByText(`Following ${domain}.`)).toBeVisible()
  await runWorkspaceJobs(page)
  await page.goto('/inspiration')
  await page.getByRole('button', { name: /^Manage brands,/ }).click()
  await expect(followed.getByText(domain, { exact: true })).toBeVisible()
  const emails = latest.getByRole('listitem')
  await expect(emails).toHaveCount(10)
  await fitsPhone(page)
  await page.getByRole('button', { name: 'Close brand manager' }).click()
  const last = emails.last().getByRole('link', { name: 'Use this design' })
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
})
