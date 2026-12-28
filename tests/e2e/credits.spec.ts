import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { login } from './accounts'
import { newOwner, ownerWithTeammate } from './new-owner'

/** The disposable local database, past row security (test-only). */
const service = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )

test('GROS-CREDITS-001 an owner without credits buys more, and they arrive', async ({
  page
}) => {
  const db = await newOwner(page, { prefix: 'credits', name: 'Credits studio' })
  await page.goto('/settings')
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Credits', exact: true })
    .click()
  const credits = page.getByRole('region', { name: 'Credits' })
  // A new store has its free $30 before any work starts.
  await expect(credits.getByText('$30.00 left')).toBeVisible()
  await expect(
    credits.getByText('$30.00 of your $30.00 free credits.')
  ).toBeVisible()
  const bar = page.getByRole('region', { name: 'GROS credits' })
  await expect(bar).toHaveCount(0)

  // The month's free credits are used up.
  const { data: tenant } = await db.from('tenants').select('id').single()
  const { data: starter } = await service()
    .from('packages')
    .select('id')
    .eq('is_default', true)
    .single()
  expect(
    (
      await service()
        .from('package_cycles')
        .insert({
          tenant_id: tenant!.id,
          package_id: starter!.id,
          snapshot: {},
          starts_at: new Date(Date.now() - 864e5).toISOString(),
          ends_at: new Date(Date.now() + 29 * 864e5).toISOString(),
          allocation_micro: 30_000_000,
          daily_micro: 10_000_000,
          used_micro: 30_000_000
        })
    ).error
  ).toBeNull()
  await page.goto('/home')
  await expect(bar).toContainText('You are out of GROS credits.')
  await bar.getByRole('link', { name: 'Buy credits' }).click()
  await expect(page).toHaveURL(/section=credits/)
  await expect(credits.getByText('$0.00 left')).toBeVisible()
  if (process.env.CREDITS_SHOTS)
    await page.screenshot({ path: `${process.env.CREDITS_SHOTS}/empty.png` })

  // Local payments are samples: the payment page pays at once.
  await expect(
    credits.getByText('Test payment. No money is taken.')
  ).toBeVisible()
  await credits.getByRole('radio', { name: '$50' }).check()
  await credits.getByRole('button', { name: 'Buy credits' }).click()
  await expect(credits.getByRole('status')).toContainText('Payment received')
  await expect(credits.getByText('$50.00 left')).toBeVisible()
  await expect(credits.getByText(/^\$50\.00 of extra credits\./)).toBeVisible()
  await expect(bar).toHaveCount(0)
  if (process.env.CREDITS_SHOTS)
    await page.screenshot({ path: `${process.env.CREDITS_SHOTS}/bought.png` })
  // Coming back again adds nothing.
  await page.reload()
  await expect(credits.getByText('$50.00 left')).toBeVisible()
  await expect(credits.getByRole('listitem')).toHaveCount(1)
})

test('GROS-CREDITS-001 staff do not see the store’s credits', async ({
  page
}) => {
  const mate = await ownerWithTeammate(page, {
    prefix: 'credit-staff',
    name: 'Staff credits studio'
  })
  await page.context().clearCookies()
  await login(page, 'staff', mate)
  await page.goto('/settings')
  await expect(
    page.getByRole('heading', { name: 'Settings', level: 1 })
  ).toBeVisible()
  await expect(
    page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Credits', exact: true })
  ).toHaveCount(0)
})

test('GROS-CREDITS-001 a super admin adds credits to a store', async ({
  page
}, info) => {
  test.skip(info.project.name.includes('mobile'), 'desktop admin only')
  const db = await newOwner(page, { prefix: 'gift', name: 'Gift studio' })
  const { data: tenant } = await db.from('tenants').select('id').single()
  await page.context().clearCookies()
  await login(page, 'admin')
  await page.goto('/admin/plans')
  const rate = page.getByRole('region', { name: 'GROS credits' })
  await expect(rate).toContainText(
    "$1.00 of real AI uses $2.00 of a store's credits."
  )
  await expect(rate).toContainText('Sample payments: no card is charged.')
  if (process.env.CREDITS_SHOTS)
    await page.screenshot({
      path: `${process.env.CREDITS_SHOTS}/admin.png`,
      fullPage: true
    })
  await page.goto(`/admin/clients/${tenant!.id}?section=billing`)
  const bought = page.getByRole('region', { name: 'Extra credits' })
  await expect(bought).toContainText('$0.00 left')
  await bought.getByText('Add or remove credits').click()
  await bought.getByLabel('Amount in US dollars').fill('15')
  await bought.getByLabel('Reason (only admins see it)').fill('Welcome gift')
  await bought.getByRole('button', { name: 'Save credits' }).click()
  await expect(bought).toContainText('$15.00 left')
  await page.goto('/admin/log')
  await expect(
    page
      .getByRole('table', { name: 'Admin log' })
      .getByText('Added $15.00 of credits for Gift studio: Welcome gift')
      .first()
  ).toBeVisible()
})
