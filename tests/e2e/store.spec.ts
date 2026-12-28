import { test, expect } from '@playwright/test'
import { login } from './accounts'

// Shopify is read only and optional (BUILD_BRIEF D2, SHOPIFY-ACCESS): no Store
// tab, and an owner who has not connected it reads of it in Settings alone.
test('V2-D2 Shopify stays out of the way: no Store tab, and /store opens the Brand page', async ({
  page
}) => {
  await login(page)
  // UI-BRAND-2: Brand is a main page.
  await page.goto('/store')
  await expect(page).toHaveURL(/\/brand$/)
  await expect(
    page.getByRole('navigation', { name: 'Brand & Store' })
  ).toHaveCount(0)
  for (const path of [
    '/brand',
    '/brand/book',
    '/brand/assets',
    '/home',
    '/gros',
    '/plan'
  ]) {
    await page.goto(path)
    await expect(page.locator('main')).toBeVisible()
    // Visible owner text only (the sample tools name the fixture "sample catalog").
    expect(await page.locator('main').innerText()).not.toMatch(/shopify/i)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
  }
})
