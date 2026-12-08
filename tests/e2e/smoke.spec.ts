import { expect, test } from '@playwright/test'
import { login } from './accounts'

test('client login presents a labelled access form', async ({ page }) => {
  await page.goto('/login')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Welcome back' })
  ).toBeVisible()
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByLabel('Password')).toBeVisible()
})

test('Home adapts to desktop and mobile viewports (UI-HOMEb)', async ({
  page
}) => {
  await login(page)
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: 'Let GROS run your campaigns'
    })
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'What can I help you do?' })
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Campaign results' })
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Your next 15 days' })
  ).toHaveCount(0)
  const setup = page.getByRole('button', { name: 'Put GROS to work' })
  await setup.click()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByRole('heading', { name: 'Which brand should GROS learn from?' })
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(setup).toBeFocused()
  // The GROS top bar wraps on a phone; nothing hides behind a menu button.
  await expect(
    page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Home', exact: true })
  ).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})

test('authenticated identities remain separated by role surface', async ({
  page
}) => {
  const cases = [
    {
      surface: 'client',
      path: '/home',
      heading: 'Let GROS run your campaigns'
    },
    {
      surface: 'admin',
      path: '/admin/dashboard',
      heading: 'Platform operations'
    }
  ] as const

  for (const account of cases) {
    await page.context().clearCookies()
    await login(page, account.surface === 'client' ? 'owner' : account.surface)
    await expect(
      page.getByRole('heading', { name: account.heading })
    ).toBeVisible()
    const response = await page.request.get(
      `/api/v1/me?surface=${account.surface}`
    )
    expect(response.ok()).toBe(true)
    expect((await response.json()).data.kind).toBe(account.surface)
  }

  const invalid = await page.request.get('/api/v1/me?surface=unknown')
  expect(invalid.status()).toBe(400)
})

test('RET-001 the designer workflow is retired (decision D3)', async ({
  page
}) => {
  for (const path of [
    '/designer/login',
    '/designer/dashboard',
    '/designer/help',
    '/designer/assignments/33333333-3333-4333-8333-333333333333'
  ])
    expect((await page.request.get(path)).status(), path).toBe(404)
  await login(page, 'admin')
  expect((await page.request.get('/admin/designers')).status()).toBe(404)
  await expect(page.getByRole('link', { name: 'Designers' })).toHaveCount(0)
})

test('RET-002 the weekly copy review is retired (decision D17)', async ({
  page
}) => {
  await login(page)
  for (const path of ['/copy-review', '/copy-review?week=2026-11-09'])
    expect((await page.request.get(path)).status(), path).toBe(404)
  await page.goto('/plan')
  await expect(page.locator('a[href^="/copy-review"]')).toHaveCount(0)
})

test('RET-002 admins read the fallback log on Operations (decision D16)', async ({
  page
}) => {
  await login(page, 'admin')
  await page.goto('/admin/operations')
  await expect(
    page.getByRole('heading', { name: 'Fallback log', exact: true })
  ).toBeVisible()
  // Empty on a fresh database; after the Plan journey's Copy email (no
  // inspiration email fits) it holds that build's line. Either is right.
  await expect(
    page
      .getByText('No fallbacks yet.')
      .or(page.getByRole('list', { name: 'Latest fallbacks, newest first' }))
  ).toBeVisible()
  await expect(page.getByText('The fallback log is unavailable.')).toHaveCount(
    0
  )
})
