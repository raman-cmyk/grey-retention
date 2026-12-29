import { test, expect } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { newOwner } from './new-owner'

test('a red holiday opens Holiday designs, asks about an offer and keeps the day', async ({
  page
}) => {
  const owner = await newOwner(page, {
    prefix: 'holiday-designs',
    name: 'Holiday fixture'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  const run = randomUUID()
  const capture = await service
    .from('competitor_captures')
    .insert({
      domain: `holiday-${run.slice(0, 8)}.test`,
      brand_name: 'Fixture competitor',
      status: 'live',
      subscription_status: 'subscribed',
      synthetic: false
    })
    .select('id')
    .single()
  expect(capture.error).toBeNull()
  const followed = await service.from('competitor_subscriptions').insert({
    tenant_id: tenant.id,
    capture_id: capture.data!.id,
    created_by: actor.id,
    label: 'Fixture competitor'
  })
  expect(followed.error).toBeNull()
  const mailbox = await service
    .from('inbox_mailboxes')
    .upsert({ key: 'fake', transport: 'fake' }, { onConflict: 'key' })
    .select('id')
    .single()
  expect(mailbox.error).toBeNull()
  const emails = [
    ['Boots are back', '#e8e4dc'],
    ['Christmas gifts for everyone', '#b9d3c0'],
    ['Happy New Year from us', '#f3d9a4']
  ].map(([subject, color], index) => ({
    id: randomUUID(),
    subject: subject!,
    color,
    received_at: new Date(Date.now() - index * 60_000).toISOString()
  }))
  const messages = await service.from('inbox_messages').insert(
    emails.map(({ id, subject, received_at }, index) => ({
      id,
      subject,
      received_at,
      mailbox_id: mailbox.data!.id,
      uidvalidity: Number.parseInt(run.slice(0, 8), 16) + 1,
      uid: index + 1,
      message_key: createHash('sha256').update(id).digest('hex'),
      state: 'too_large',
      raw_bytes: 1,
      synthetic: false
    }))
  )
  expect(messages.error).toBeNull()
  const stored = await service.from('competitor_emails').insert(
    emails.map(({ id, subject, color, received_at }) => ({
      capture_id: capture.data!.id,
      inbox_message_id: id,
      external_id: id,
      received_at,
      subject,
      text_content: subject,
      safe_html: `<table width="600" bgcolor="${color}" style="margin:0 auto"><tr><td align="center" height="900"><h1>${subject}</h1></td></tr></table>`,
      format_override: 'design',
      micro: {},
      synthetic: false
    }))
  )
  expect(stored.error).toBeNull()
  await page.route('**/api/v1/campaign-setups', async (route) => {
    const request = route.request().postDataJSON()
    if (request.op === 'save')
      return route.fulfill({
        json: {
          setup: {
            id: run,
            revision: 1,
            state: 'draft',
            input: request.input
          }
        }
      })
    return route.fulfill({
      json: {
        options: {
          timezone: 'UTC',
          products: [{ id: 'fixture', title: 'Fixture balm' }],
          audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
          offers: [
            { code: 'NEWYEAR15', percent: 15, expiresAt: null },
            { code: 'THANKS10', percent: 10, expiresAt: null }
          ]
        }
      }
    })
  })

  // 31 December of this year is never in the past.
  const year = new Date().getUTCFullYear()
  await page.goto(`/plan?month=${year}-12`)
  await page
    .getByRole('region', { name: 'Month calendar' })
    .getByRole('button', { name: 'New Year’s Eve' })
    .click()
  const designs = page.getByRole('dialog', { name: 'Holiday designs' })
  await expect(designs).toBeVisible()
  await expect(page).toHaveURL(
    new RegExp(`date=${year}-12-31&gallery=1&holiday=1`)
  )
  const choices = designs
    .getByRole('region', { name: 'Find a campaign design' })
    .locator('.campaign-reference-tile-choice')
  await expect(choices).toHaveCount(2)
  await expect(choices.first()).toHaveAccessibleName('Happy New Year from us')
  await expect(
    designs
      .getByRole('region', { name: 'Other holidays' })
      .getByRole('button', { name: 'Christmas gifts for everyone' })
  ).toBeVisible()

  const question = designs.getByRole('group', {
    name: 'Are you planning a special offer for New Year’s Eve?'
  })
  await question.getByRole('button', { name: 'Yes' }).click()
  await question.getByLabel('Discount code').selectOption('NEWYEAR15')
  await choices.first().click()
  await designs.getByRole('button', { name: 'Steal this email' }).click()

  const check = page.getByRole('dialog', { name: 'Steal this email' })
  await expect(check.getByLabel('Offer')).toHaveValue('NEWYEAR15')
  await expect(check.getByLabel('Date', { exact: true })).toHaveValue(
    `${year}-12-31`
  )
  await expect(check.getByLabel('Brief')).toHaveValue(
    /New Year’s Eve email for December 31/
  )
  await check.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(designs).toBeVisible()
  await expect(question.getByLabel('Discount code')).toHaveValue('NEWYEAR15')
})
