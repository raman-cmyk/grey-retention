import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { describeSegment, mockSegments } from './describe-segment'
import { newOwner } from './new-owner'

// CAMP-REUSE-001: Use again asks for a day and a segment, never the setup.
// Klaviyo's answers are made up here: nothing leaves this computer.
test('Use again opens its own window with the same segment chosen', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'reuse', name: 'Reuse studio' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  const sentAt = new Date(Date.now() - 60_000).toISOString()
  const actor = (await owner.auth.getUser()).data.user!
  const run = await service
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
  expect(run.error).toBeNull()
  const segment = (id: string, name: string) => ({
    id,
    kind: 'segment',
    name,
    active: true,
    starred: false,
    excludedOnly: false
  })
  const saved = await service.from('klaviyo_history').upsert({
    tenant_id: tenant.id,
    run_id: run.data!.id,
    live: true,
    state: 'ready',
    complete: true,
    read_at: new Date().toISOString(),
    snapshot: {
      currency: 'USD',
      timezone: 'Asia/Kathmandu',
      sendsPerWeek: 2,
      usualSendTime: '10:00',
      sent: [
        {
          id: 'SentOne',
          campaignId: 'CampaignOne',
          name: 'G | Cyber Monday last hours',
          subject: 'Did our skincare sale get buried today?',
          preview: 'It ends tonight',
          sentAt,
          offer: false,
          collecting: false,
          abTest: false,
          strategy: 'static',
          recipients: 4120,
          opens: 1700,
          clicks: 90,
          orders: 14,
          revenue: 812,
          revenuePerRecipient: 0.2,
          openRate: 0.41,
          clickRate: 0.02,
          unsubscribeRate: 0.001
        }
      ],
      scheduled: [],
      flows: [],
      audiences: [
        segment('SegOne', 'G | Engaged 180 Days'),
        segment('SegTwo', 'G | Engaged 90 Days')
      ],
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
  expect(saved.error).toBeNull()
  await page.route('**/api/v1/campaign-designs/**', (route) =>
    route.fulfill({
      json: { state: 'ready', html: '<h1>Last hours</h1><p>Ends tonight.</p>' }
    })
  )
  const asked: Record<string, unknown>[] = []
  await page.route('**/api/v1/campaign-reuse**', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { sentTo: ['SegTwo'] } })
    asked.push(route.request().postDataJSON())
    return route.fulfill({ json: { state: 'scheduled', url: null } })
  })

  const segments = await mockSegments(page)
  await page.setViewportSize({ width: 1470, height: 775 })
  await page.goto('/plan?view=list')
  await page.getByRole('button', { name: /Cyber Monday last hours/ }).click()
  await page.getByRole('button', { name: 'Use again' }).click()
  const dialog = page.getByRole('dialog', { name: 'Use again' })
  await expect(dialog.getByLabel('Who')).toHaveValue('SegTwo')
  await expect(dialog.getByText('Products and campaign details')).toHaveCount(0)
  for (const size of [
    { width: 1280, height: 620 },
    { width: 1470, height: 775 }
  ]) {
    await page.setViewportSize(size)
    await expect(
      dialog.getByRole('button', { name: 'Schedule' })
    ).toBeInViewport({ ratio: 1 })
  }
  if (process.env.REUSE_SHOTS)
    await page.screenshot({
      path: `${process.env.REUSE_SHOTS}/1-use-again.png`
    })
  // SEG-DESCRIBE-001: the icon beside Who makes a segment and chooses it.
  await describeSegment(
    page,
    dialog,
    process.env.REUSE_SHOTS && `${process.env.REUSE_SHOTS}/segment`
  )
  await expect(dialog.getByLabel('Who')).toHaveValue('NewSeg')
  expect(segments.asked.map(({ op }) => op)).toEqual([
    'describe',
    'create',
    'people'
  ])
  await dialog.getByLabel('Who').selectOption('SegOne')
  await dialog.getByRole('button', { name: 'Schedule' }).click()
  const done = page.getByRole('dialog', { name: 'Scheduled in Klaviyo' })
  await expect(done).toBeVisible()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({
    op: 'schedule',
    message: 'SentOne',
    audience: 'SegOne'
  })
  if (process.env.REUSE_SHOTS)
    await page.screenshot({
      path: `${process.env.REUSE_SHOTS}/2-scheduled.png`
    })
  await done.getByRole('button', { name: 'Done' }).click()
  await expect(done).toHaveCount(0)
})
