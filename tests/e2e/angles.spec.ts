import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { ownerWithTeammate } from './new-owner'
import { login } from './accounts'

const card = (page: Page, title: string) =>
  page.getByRole('region', { name: title, exact: true })

test('ANGLE-001 the owner approves, edits and refuses angles from emails and ads', async ({
  page,
  browser
}) => {
  test.setTimeout(180_000)
  const mate = await ownerWithTeammate(page, {
    prefix: 'angles',
    name: 'Angle studio'
  })
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const people = await service.auth.admin.listUsers({ perPage: 1000 })
  const staff = people.data.users.find((u) => u.email === mate.email)!
  const membership = await service
    .from('tenant_memberships')
    .select('tenant_id')
    .eq('profile_id', staff.id)
    .single()
  const tenant = membership.data!.tenant_id as string

  // The brand's identity, saved as the owner does on Brand.
  await page.goto('/brand/about')
  const identity = card(page, 'Brand identity')
  await identity.getByRole('button', { name: 'Edit Brand identity' }).click()
  await identity.getByLabel('Brand name', { exact: true }).fill('North Pan')
  await identity.getByLabel('Website', { exact: true }).fill('northpan.example')
  await identity.getByRole('button', { name: 'Save brand identity' }).click()
  await expect(identity.getByText(/^Saved\./)).toBeVisible()

  // Sent emails and what the reader found in them. The third is to be read
  // again (ANGLE-005): what an earlier read said of it is not offered.
  const sent = ['One', 'Two', 'Three'].map((n) => ({
    tenant_id: tenant,
    message_id: `Angle${n}`,
    campaign_id: `Campaign${n}`,
    status: 'sent',
    subject: `Email ${n}`,
    channel: 'email',
    content_known: true,
    send_at: new Date().toISOString(),
    results: { conversion_value: 620 }
  }))
  expect(
    (await service.from('klaviyo_campaigns').insert(sent)).error
  ).toBeNull()
  expect(
    (
      await service.rpc('record_email_angles', {
        t: tenant,
        emails: [
          {
            id: 'AngleOne',
            words: 'One pan replaces five pots',
            kind: 'replaces'
          },
          {
            id: 'AngleTwo',
            words: 'Made from one block of steel',
            offer: '10%'
          },
          { id: 'AngleThree', words: 'A reason from an earlier read' }
        ]
      })
    ).error
  ).toBeNull()
  expect(
    (
      await service
        .from('klaviyo_campaigns')
        .update({ angle_read_at: null })
        .eq('tenant_id', tenant)
        .eq('message_id', 'AngleThree')
    ).error
  ).toBeNull()

  // Campaigns works as before and asks for the angles (ANGLE-002).
  await page.goto('/plan')
  await expect(
    page.getByRole('link', { name: 'Approve your angles' })
  ).toHaveAttribute('href', '/brand/angles')
  await expect(
    page.getByRole('region', { name: 'Campaign dates' })
  ).toBeVisible()

  // Brand's menu leads there, from any part (UI-BRAND-8).
  await page.goto('/brand')
  await page
    .getByRole('navigation', { name: 'Brand', exact: true })
    .getByRole('link', { name: /^Angles/ })
    .click()
  await expect(page).toHaveURL(/\/brand\/angles$/)
  const list = card(page, 'Approve your angles')
  await expect(
    list.getByText('1 past email · 620 in sales', { exact: true })
  ).toBeVisible()
  await expect(
    list.getByText('1 past email · 620 in sales · it had an offer')
  ).toBeVisible()
  await expect(page.getByText('A reason from an earlier read')).toHaveCount(0)

  // Claude opens with the prompt for this brand.
  const ads = card(page, 'Learn from my ads')
  const href = await ads
    .getByRole('link', { name: 'Learn from my ads' })
    .getAttribute('href')
  const prompt = new URL(href!).searchParams.get('q')!
  const code = `GR-${createHash('sha256').update(`angles:${tenant}`).digest('hex').slice(0, 8)}`
  expect(prompt).toContain('northpan.example')
  expect(prompt).toContain(code)
  expect(prompt).toContain('Read only.')

  const answer = (over: object = {}) =>
    JSON.stringify({
      gros: 'angles-v1',
      code,
      source: 'ads_manager',
      page: 'North Pan',
      websites: ['northpan.example'],
      currency: 'USD',
      from: '2026-01-01',
      to: '2026-12-01',
      angles: [
        {
          angle: 'One pan replaces five pots',
          rests_on: 'replaces',
          only_for: null,
          ads: 12,
          spend: 1000,
          purchases: 40,
          purchase_value: 3000,
          roas: 3
        },
        {
          angle: 'Cures your eczema overnight',
          rests_on: 'other',
          only_for: null,
          ads: 1,
          spend: 10,
          purchases: 1,
          purchase_value: 20,
          roas: 2
        }
      ],
      ...over
    })
  const paste = async (text: string) => {
    await ads.getByLabel('Claude’s answer').fill(text)
    await ads.getByRole('button', { name: 'Save answer' }).click()
  }
  // Another brand's answer is refused and saves nothing.
  await paste(answer({ websites: ['othershop.example'] }))
  await expect(
    ads.getByText(/These ads link to othershop\.example/)
  ).toBeVisible()
  await paste(answer())
  await expect(
    ads.getByText(/1 angle read from your ads\. 1 left out/)
  ).toBeVisible()
  await expect(
    list.getByText('12 ads · $1,000 spent · 40 purchases · 3.0 ROAS')
  ).toBeVisible()
  await expect(page.getByText(/eczema/)).toHaveCount(0)

  // Edit is checked, then saved, and still waits for Approve.
  const steel = list.getByRole('listitem').filter({ hasText: 'block of steel' })
  await steel.getByText('Edit', { exact: true }).click()
  await steel.getByLabel('Angle', { exact: true }).fill('20% off every pan')
  await steel.getByRole('button', { name: /^Save/ }).click()
  await expect(list.getByText(/A discount is not an angle/)).toBeVisible()
  await steel
    .getByLabel('Angle', { exact: true })
    .fill('One solid block of steel')
  await steel.getByRole('button', { name: /^Save/ }).click()
  const edited = list
    .getByRole('listitem')
    .filter({ hasText: 'One solid block of steel' })
  await expect(edited.getByRole('button', { name: /^Approve/ })).toBeVisible()

  // Approve one, refuse the other.
  await list
    .getByRole('button', { name: 'Approve: One pan replaces five pots' })
    .click()
  const approved = card(page, 'Your angles')
  await expect(approved.getByText('Approved', { exact: true })).toBeVisible()
  page.once('dialog', (d) => void d.accept())
  await approved
    .getByRole('button', { name: 'Not us: One solid block of steel' })
    .click()
  // Gone from the list; Undo still names it (UI-BRAND-12).
  await expect(
    approved
      .getByRole('listitem')
      .filter({ hasText: 'One solid block of steel' })
  ).toHaveCount(0)
  await expect(
    approved.getByRole('button', { name: 'Undo “One solid block of steel”' })
  ).toBeVisible()
  await page.goto('/brand')
  await expect(card(page, 'At a glance').getByText(/1 in use/)).toBeVisible()

  await page.goto('/plan')
  await expect(
    page.getByRole('region', { name: 'Campaign dates' })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Approve your angles' })
  ).toHaveCount(0)

  // A teammate reads them and cannot decide.
  const other = await browser.newContext()
  const matePage = await other.newPage()
  await login(matePage, 'staff', mate)
  await matePage.goto('/brand/angles')
  const theirs = card(matePage, 'Your angles')
  await expect(theirs.getByText('One pan replaces five pots')).toBeVisible()
  await expect(theirs.getByRole('button')).toHaveCount(0)
  await expect(card(matePage, 'Learn from my ads')).toHaveCount(0)
  await other.close()
})
