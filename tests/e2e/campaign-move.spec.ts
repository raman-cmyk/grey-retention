import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { newOwner } from './new-owner'

// CAMP-MOVE-001: the owner moves campaigns on the calendar, and GROS's ideas
// open from a pill above it. Klaviyo is switched off here: nothing leaves
// this computer.
test.use({ deviceScaleFactor: process.env.MOVE_SHOTS ? 2 : 1 })
test('Campaigns move to another day, and GROS suggests opens above the calendar', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'move', name: 'Move studio' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  // Next month, so every day in it can still be chosen.
  const now = new Date()
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1))
  const month = first.toISOString().slice(0, 7)
  const day = (n: number) => `${month}-${String(n).padStart(2, '0')}`
  const spoken = (n: number) =>
    new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(`${day(n)}T00:00:00Z`))
  const emails = [
    { title: 'New collection first look', day: 6 },
    { title: 'How we make our balm', day: 14 }
  ]
  // Written emails that wait: the day is his own choice.
  const drafts = await service.from('reference_campaigns').insert(
    emails.map((e) => ({
      tenant_id: tenant.id,
      actor_id: actor.id,
      request_key: randomUUID(),
      reference_id: randomUUID(),
      timezone: 'Asia/Kathmandu',
      state: 'ready',
      draft: {
        subject: e.title,
        preview: 'A first look',
        html: '<p>Hello</p>',
        links: []
      },
      edits: {
        subject: e.title,
        preview: 'A first look',
        links: [],
        date: day(e.day),
        time: '10:00',
        audience: 'Engaged90'
      }
    }))
  )
  expect(drafts.error).toBeNull()
  const job = await service
    .from('job_runs')
    .insert({
      tenant_id: tenant.id,
      kind: 'brand.read_history',
      idempotency_key: randomUUID(),
      status: 'succeeded',
      input: {},
      created_by: actor.id
    })
    .select('id')
    .single()
  expect(job.error).toBeNull()
  const history = await service.from('klaviyo_history').upsert({
    tenant_id: tenant.id,
    run_id: job.data!.id,
    live: true,
    state: 'ready',
    complete: true,
    read_at: new Date().toISOString(),
    snapshot: {
      currency: 'USD',
      timezone: 'Asia/Kathmandu',
      sendsPerWeek: 2,
      usualSendTime: '10:00',
      sent: [],
      scheduled: [
        {
          id: 'MsgOne',
          campaignId: 'CampOne',
          subject: 'Winter sale last call',
          sendAt: `${day(20)}T04:15:00Z`,
          date: day(20),
          audienceIds: [],
          offer: true
        }
      ],
      flows: [],
      audiences: [],
      flowsRead: true,
      window: { sentDays: 365, sentCap: 300, flowDays: 90 },
      parts: {
        sent: true,
        scheduled: true,
        audiences: true,
        campaignReport: true,
        flows: true,
        flowReport: true,
        lists: true,
        segments: true
      }
    }
  })
  expect(history.error).toBeNull()

  const shot = async (name: string) => {
    if (process.env.MOVE_SHOTS)
      await page.screenshot({
        path: `${process.env.MOVE_SHOTS}/${name}.png`,
        style: 'nextjs-portal { display: none }'
      })
  }
  await page.setViewportSize({ width: 1470, height: 775 })
  await page.goto(`/plan?month=${month}`)
  // The square of a day holds the button that plans a campaign for it.
  const cell = (n: number) =>
    page.locator('.campaign-day').filter({
      has: page.getByRole('button', {
        name: `Plan a campaign for ${spoken(n)}`
      })
    })
  await expect(cell(6)).toContainText(emails[0]!.title)
  await shot('1-calendar')

  // Click the move button, then the day.
  await page
    .getByRole('button', { name: `Move ${emails[0]!.title} to another day` })
    .click()
  await shot('2-choose-a-day')
  await page.getByRole('button', { name: `Move to ${spoken(9)}` }).click()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
  await expect(cell(9)).toContainText(emails[0]!.title)
  await shot('3-moved')
  await page.reload()
  await expect(cell(9)).toContainText(emails[0]!.title)
  await expect(cell(6)).not.toContainText(emails[0]!.title)

  // Drag, then put it back.
  await cell(14).locator('.campaign-calendar-item').dragTo(cell(16))
  await expect(cell(16)).toContainText(emails[1]!.title)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(cell(14)).toContainText(emails[1]!.title)
  await expect(page.getByText(/^Back on /)).toBeVisible()

  // Scheduled in Klaviyo: it asks first, and a refusal leaves it in place.
  await page
    .getByRole('button', {
      name: 'Move Winter sale last call to another day'
    })
    .click()
  await page.getByRole('button', { name: `Move to ${spoken(22)}` }).click()
  const bar = page.getByRole('group', { name: 'Move campaign' })
  await expect(bar).toContainText('It moves in Klaviyo too.')
  await shot('4-scheduled-asks')
  await bar.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(page.getByText(/Nothing was moved/)).toBeVisible()
  await expect(cell(20)).toContainText('Winter sale last call')

  // GROS suggests: above the calendar, which it pushes down.
  const pill = page.getByRole('button', { name: 'GROS suggests' })
  const top = async () => (await cell(14).boundingBox())!.y
  const before = await top()
  await pill.click()
  const panel = page.getByRole('region', { name: 'What to send next' })
  await expect(panel).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(top).toBeGreaterThan(before)
  await shot('5-gros-suggests')
  await page.setViewportSize({ width: 1280, height: 620 })
  await expect(pill).toBeInViewport({ ratio: 1 })
  await shot('6-small-window')
  await page.getByRole('button', { name: 'Close suggestions' }).click()
  await expect(panel).toBeHidden()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await shot('7-list')
})
