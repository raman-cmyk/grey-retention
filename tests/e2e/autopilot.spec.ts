import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { newOwner } from './new-owner'

// AUTOPILOT-001: the main GROS of a store on Autopilot, in the chat on Home.
// The store is made up, and Klaviyo and paid AI are switched off: nothing is
// written by AI and nothing leaves this computer.
test.use({ deviceScaleFactor: process.env.AUTOPILOT_SHOTS ? 2 : 1 })
test('Autopilot reads the past, goes through the drafts and then plans', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'pilot', name: 'Fern & Fold' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  const ok = ({ error }: { error: unknown }) => expect(error).toBeNull()
  const day = (n: number) =>
    new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const jobs = await service
    .from('job_runs')
    .insert(
      ['brand.read_history', 'brand.read_catalog'].map((kind) => ({
        tenant_id: tenant.id,
        kind,
        idempotency_key: randomUUID(),
        status: 'succeeded',
        input: {},
        created_by: actor.id
      }))
    )
    .select('id')
  ok(jobs)
  const sent = [
    { subject: 'The apron we wear every day', ago: 12, rate: 0.031, rpr: 0.42 },
    { subject: 'New linen, three colors', ago: 19, rate: 0.024, rpr: 0.31 },
    { subject: '10% off this weekend', ago: 26, rate: 0.019, rpr: 0.22 },
    { subject: 'How to wash linen', ago: 33, rate: 0.022, rpr: 0.12 }
  ]
  ok(
    await service.from('klaviyo_history').upsert({
      tenant_id: tenant.id,
      run_id: jobs.data![0]!.id,
      live: true,
      state: 'ready',
      complete: true,
      read_at: new Date().toISOString(),
      snapshot: {
        currency: 'USD',
        timezone: 'Asia/Kathmandu',
        sendsPerWeek: 2,
        usualSendTime: '10:00',
        sent: sent.map((e, i) => ({
          id: `Msg${i}`,
          campaignId: `Camp${i}`,
          name: e.subject,
          subject: e.subject,
          preview: null,
          sentAt: `${day(-e.ago)}T04:15:00Z`,
          offer: e.subject.includes('%'),
          collecting: false,
          abTest: false,
          strategy: 'static',
          recipients: 5200,
          opens: 2300,
          clicks: Math.round(5200 * e.rate),
          orders: 30,
          revenue: Math.round(5200 * e.rpr),
          revenuePerRecipient: e.rpr,
          openRate: 0.44,
          clickRate: e.rate,
          unsubscribeRate: 0.001
        })),
        scheduled: [],
        flows: [],
        audiences: [
          {
            id: 'Engaged90',
            kind: 'segment',
            name: 'Engaged 90 days',
            active: true,
            starred: false,
            excludedOnly: false
          }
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
  )
  ok(
    await service.from('products').insert(
      ['Linen Apron', 'Linen Tea Towel', 'Bread Bag'].map((title, i) => ({
        tenant_id: tenant.id,
        title,
        url: `https://fern-fold.example/${i}`,
        price_minor: 3200,
        currency: 'USD',
        stock: 40,
        stock_observed_at: new Date().toISOString(),
        source: 'klaviyo',
        external_id: `item-${i}`,
        image_url: `https://fern-fold.example/${i}.jpg`,
        catalog_run_id: jobs.data![1]!.id,
        bestseller_rank: i + 1,
        units_90d: 90 - i * 20
      }))
    )
  )
  ok(
    await service.from('catalog_status').insert({
      tenant_id: tenant.id,
      run_id: jobs.data![1]!.id,
      state: 'ready',
      source: 'api',
      products: 3,
      featurable: 3,
      currency: 'USD',
      live: true
    })
  )
  // A finished design he can call final, and one without an audience.
  const design = (words: string, color: string) =>
    `<div style="font-family:Arial;text-align:center;background:${color};padding:48px 32px"><h1 style="font-size:34px;margin:0 0 16px">${words}</h1><p style="font-size:17px;line-height:1.6">Woven in small runs, washed once, and made for real kitchens.</p><p style="display:inline-block;background:#1f3a2c;color:#fff;padding:14px 26px">Shop linen</p></div>`
  const input = {
    mode: 'single',
    title: 'The apron is back',
    brief: 'Our apron is back.',
    date: day(8),
    time: '10:00',
    channel: 'email_design',
    playbook: null,
    intensity: 'balanced',
    productIds: ['item-0'],
    audience: 'Engaged90',
    offerCode: null,
    reference: null,
    references: {},
    skipped: []
  }
  const saved = await owner.rpc('save_campaign_setup', {
    t: tenant.id,
    request: randomUUID(),
    expected: 0,
    input
  })
  ok(saved)
  const setup = saved.data as string
  // Submitted without a real build: the finished design is put in below.
  ok(
    await service.rpc('submit_campaign_setup', {
      t: tenant.id,
      actor: actor.id,
      target: setup,
      expected: 1,
      prepared: {
        preview: {
          timezone: 'Asia/Kathmandu',
          messages: [
            {
              index: 0,
              title: 'Apron',
              channel: 'sms',
              skipped: false,
              instant: `${day(8)}T04:15:00Z`
            }
          ]
        },
        plan: { batches: [] }
      }
    })
  )
  const draft = (title: string, date: string, color: string, more: object) => ({
    tenant_id: tenant.id,
    actor_id: actor.id,
    request_key: randomUUID(),
    reference_id: randomUUID(),
    timezone: 'Asia/Kathmandu',
    state: 'ready',
    draft: {
      subject: title,
      preview: 'Woven in small runs',
      html: design(title, color),
      links: []
    },
    edits: {
      subject: title,
      preview: 'Woven in small runs',
      links: [],
      date,
      time: '10:00',
      audience: 'Engaged90'
    },
    image_path: 'desktop.jpg',
    phone_path: 'phone.jpg',
    checkpoint: {},
    ...more
  })
  const drafts = await service
    .from('reference_campaigns')
    .insert([
      draft('The apron is back', day(8), '#f3efe4', {
        checkpoint: {
          setup: {
            id: setup,
            title: input.title,
            brief: input.brief,
            goal: input.brief,
            date: input.date,
            time: input.time,
            products: [{ id: 'item-0', title: 'Linen Apron' }],
            offer: null,
            audience: { id: 'Engaged90', label: 'Engaged 90 days' }
          }
        }
      }),
      draft('A gift for bakers', day(10), '#e9ece2', {}),
      draft('Summer table ideas', day(12), '#efe6dc', {})
    ])
    .select('id')
  ok(drafts)

  const shot = async (name: string) => {
    if (process.env.AUTOPILOT_SHOTS)
      await page.screenshot({
        path: `${process.env.AUTOPILOT_SHOTS}/${name}.png`,
        fullPage: true,
        style: 'nextjs-portal { display: none }'
      })
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  // On Manual, the chat on Home is as before.
  await page.goto('/home')
  await expect(
    page.getByRole('heading', { name: 'What can I help you do?' })
  ).toBeVisible()
  const autopilot = page.getByRole('region', { name: 'Autopilot' })
  await expect(autopilot).toHaveCount(0)

  const on = await page.request.post('/api/v1/campaign-delivery', {
    data: { op: 'setMode', mode: 'autopilot', revision: 0, confirmed: true },
    headers: { origin: new URL(page.url()).origin }
  })
  expect(on.ok()).toBe(true)
  await page.goto('/home')
  await expect(autopilot).toBeVisible()
  // The study, counted from the past campaigns.
  await expect(autopilot).toContainText('I read 4 campaigns', {
    timeout: 60_000
  })
  await expect(autopilot).toContainText('The apron we wear every day')
  await expect(
    autopilot.getByRole('heading', { name: 'Is this one final?' })
  ).toBeVisible()
  await expect(autopilot).toContainText('2 more drafts after this one.')
  await expect(
    autopilot
      .frameLocator('iframe')
      .getByRole('heading', { name: 'The apron is back' })
  ).toBeVisible()
  if (process.env.AUTOPILOT_SHOTS) {
    await autopilot.scrollIntoViewIfNeeded()
    await page.waitForTimeout(1500)
  }
  // The email is on the left, the questions in a phone-width column beside it.
  const email = (await autopilot
    .getByRole('region', { name: 'The email' })
    .boundingBox())!
  const ask = (await autopilot
    .getByRole('article', { name: 'The apron is back' })
    .boundingBox())!
  expect(ask.x).toBeGreaterThan(email.x + email.width)
  expect(ask.width).toBeLessThan(400)
  await shot('1-first-draft')
  // He changes a design by talking to GROS, over the same page.
  await autopilot.getByRole('button', { name: 'Change it with GROS' }).click()
  const editor = page.getByRole('dialog')
  await expect(editor).toBeVisible()
  await expect(editor).toContainText('The apron is back')
  if (process.env.AUTOPILOT_SHOTS)
    await page.screenshot({
      path: `${process.env.AUTOPILOT_SHOTS}/1b-change.png`,
      style: 'nextjs-portal { display: none }'
    })
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)

  // Nothing goes out before his answer, whatever the sweep does.
  const allowed = () =>
    service.rpc('autopilot_ready_cards', { t: tenant.id, actor: actor.id })
  expect((await allowed()).data).toEqual([])
  await autopilot.getByRole('button', { name: 'It is final' }).click()

  // The second has no audience: it can be kept, with his wish.
  const second = autopilot.getByRole('article', { name: 'A gift for bakers' })
  await expect(second).toBeVisible()
  await expect(second.getByRole('button', { name: 'It is final' })).toHaveCount(
    0
  )
  expect((await allowed()).data).toEqual([drafts.data![0]!.id])
  await second
    .getByLabel('Tell GROS what to change')
    .fill('Make it about the Bread Bag')
  await shot('2-second-draft')
  await second.getByRole('button', { name: 'Keep it in the strategy' }).click()
  const third = autopilot.getByRole('article', { name: 'Summer table ideas' })
  await expect(third).toBeVisible()

  // An answer can be taken back.
  await autopilot
    .getByRole('button', { name: 'Undo your answer for The apron is back' })
    .click()
  await expect(
    autopilot.getByRole('article', { name: 'The apron is back' })
  ).toBeVisible()
  expect((await allowed()).data).toEqual([])
  await autopilot.getByRole('button', { name: 'It is final' }).click()
  await expect(third).toBeVisible()

  // GROS plans only for a store it can make emails for: his Claude is connected.
  ok(
    await service.from('client_design_credentials').insert({
      tenant_id: tenant.id,
      actor_id: actor.id,
      refresh_expires: new Date(Date.now() + 86_400_000).toISOString()
    })
  )
  await autopilot
    .getByRole('button', { name: 'Leave the rest to GROS' })
    .click()
  await expect(
    autopilot.getByRole('heading', { name: 'Coming campaigns' })
  ).toBeVisible()
  await expect(autopilot.getByRole('listitem').first()).toBeVisible()
  // The plan holds the draft he kept, on a day of its own.
  await expect
    .poll(
      async () => {
        const items = await service
          .from('autopilot_items')
          .select('title,answer,day,error,plan')
          .eq('tenant_id', tenant.id)
          .eq('answer', 'planned')
        return items.data?.map((i) => i.title)
      },
      { timeout: 60_000 }
    )
    .toContain('A gift for bakers')
  const planned = (
    await service
      .from('autopilot_items')
      .select('title,day,error')
      .eq('tenant_id', tenant.id)
      .eq('answer', 'planned')
  ).data!
  const days = planned.map((i) => i.day)
  expect(new Set(days).size).toBe(days.length)
  expect(days).not.toContain(day(8))
  await page.reload()
  await expect(autopilot.getByText('The apron is back').first()).toBeVisible()
  await expect(autopilot).toContainText(
    'Sending from GROS to Klaviyo is switched off'
  )
  await expect(
    autopilot.getByRole('button', { name: 'Do not send A gift for bakers' })
  ).toBeVisible({ timeout: 30_000 })
  await shot('3-coming')

  // He stops one right there.
  await autopilot
    .getByRole('button', { name: 'Do not send A gift for bakers' })
    .click()
  await expect(
    autopilot.getByRole('button', { name: 'Do not send A gift for bakers' })
  ).toHaveCount(0)
})
