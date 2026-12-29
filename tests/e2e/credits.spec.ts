import { randomUUID } from 'node:crypto'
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
  await expect(credits.getByText('300 credits left')).toBeVisible()
  await expect(credits.getByText('300 of 300')).toBeVisible()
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
  await expect(credits.getByText('0 credits left')).toBeVisible()
  if (process.env.CREDITS_SHOTS)
    await page.screenshot({ path: `${process.env.CREDITS_SHOTS}/empty.png` })

  // Local payments are samples: the payment page pays at once.
  await credits.getByRole('button', { name: 'Buy credits' }).click()
  const buy = page.getByRole('dialog', { name: 'Buy credits' })
  await expect(buy.getByText('Test payment. No money is taken.')).toBeVisible()
  await buy.getByRole('radio', { name: /^1,000 credits/ }).check()
  await buy.getByRole('radio', { name: /^500 credits/ }).check()
  if (process.env.CREDITS_SHOTS)
    await page.screenshot({ path: `${process.env.CREDITS_SHOTS}/buy.png` })
  await buy.getByRole('button', { name: 'Pay $50' }).click()
  await expect(credits.getByRole('status')).toContainText('Payment received')
  await expect(credits.getByText('500 credits left')).toBeVisible()
  await expect(credits.getByText('500 of 500')).toBeVisible()
  await expect(bar).toHaveCount(0)
  if (process.env.CREDITS_SHOTS)
    await page.screenshot({ path: `${process.env.CREDITS_SHOTS}/bought.png` })
  // Coming back again adds nothing.
  await page.reload()
  await expect(credits.getByText('500 credits left')).toBeVisible()
  await expect(credits.getByRole('listitem')).toHaveCount(1)
})

test('CREDITS-002 the page lists what each job really used', async ({
  page
}) => {
  const db = await newOwner(page, { prefix: 'used', name: 'Used studio' })
  const admin = service()
  const { data: tenant } = await db.from('tenants').select('id').single()
  const t = tenant!.id
  const actor = (await db.auth.getUser()).data.user!.id
  const use = async (name: string, micro: number) => {
    const { data: hold, error } = await admin.rpc('reserve_ai_usage', {
      t,
      operation: `ai:copy:${name}:${randomUUID()}`,
      feature: 'copy',
      estimate: micro
    })
    expect(error).toBeNull()
    expect(
      (
        await admin.rpc('settle_ai_usage', {
          t,
          reservation: hold,
          actual: micro
        })
      ).error
    ).toBeNull()
  }
  await use('historian:past-emails', 62_000)
  for (const [subject, micro] of [
    ['Gifts under $50', 880_000],
    ['Order by Friday', 1_010_000],
    ['The slow morning edit', 950_000]
  ] as const) {
    const id = randomUUID()
    expect(
      (
        await admin.from('reference_campaigns').insert({
          id,
          tenant_id: t,
          actor_id: actor,
          request_key: randomUUID(),
          reference_id: randomUUID(),
          timezone: 'Asia/Kathmandu',
          state: 'ready',
          draft: { subject, preview: 'Preview', html: '<p>Email</p>' }
        })
      ).error
    ).toBeNull()
    await use(`reference-email-replicator:replica:${id}:1:0`, micro - 100_000)
    await use(`visual-inspector:inspect:${id}:1:0`, 100_000)
  }
  await page.goto('/settings?section=credits')
  const used = page.getByRole('region', { name: 'Used this month' })
  await expect(used.getByRole('listitem')).toHaveCount(4)
  await expect(used.getByRole('listitem').first()).toContainText(
    /The slow morning edit.*19$/
  )
  await expect(used.getByRole('listitem').last()).toContainText(
    /Background work.*1\.2$/
  )
  await expect(
    page.getByRole('region', { name: 'What work usually uses' })
  ).toContainText('About 19')
  if (process.env.CREDITS_SHOTS)
    await page.screenshot({
      path: `${process.env.CREDITS_SHOTS}/used.png`,
      fullPage: true
    })
  // The same numbers stand beside the button that starts an email.
  const read = await page.request.get('/api/v1/credit-use')
  expect(await read.json()).toEqual({
    leftMicro: 30_000_000 - 5_804_000,
    usual: { email: 1_900_000 }
  })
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

test('CREDITS-002 staff get no numbers beside the buttons either', async ({
  page
}) => {
  const mate = await ownerWithTeammate(page, {
    prefix: 'use-staff',
    name: 'Staff use studio'
  })
  await page.context().clearCookies()
  await login(page, 'staff', mate)
  const read = await page.request.get('/api/v1/credit-use')
  expect(await read.json()).toEqual({ leftMicro: null, usual: {} })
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
    "$1.00 of real AI uses $2.00 of a store's credits (20 credits)."
  )
  await expect(rate).toContainText('Sample payments: no card is charged.')
  await expect(
    rate.getByRole('table', { name: 'What work costs, last 30 days' })
  ).toContainText('You keep')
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
