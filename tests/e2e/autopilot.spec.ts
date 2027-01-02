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
  page.setDefaultTimeout(20_000)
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

  const autopilot = page.getByRole('region', { name: 'New conversation' })
  const shot = async (name: string) => {
    if (!process.env.AUTOPILOT_SHOTS) return
    await page.waitForTimeout(600)
    await page.screenshot({
      path: `${process.env.AUTOPILOT_SHOTS}/${name}.png`,
      style: 'nextjs-portal { display: none }'
    })
  }
  await page.setViewportSize({ width: 1470, height: 775 })
  // On Manual, the chat on Home is as before.
  await page.goto('/home')
  await expect(
    page.getByRole('heading', { name: 'What should we work on?' })
  ).toBeVisible()
  const turnOff = page.getByRole('button', { name: 'Turn off', exact: true })
  await expect(turnOff).toHaveCount(0)
  await shot('0-without-autopilot')

  const on = await page.request.post('/api/v1/campaign-delivery', {
    data: { op: 'setMode', mode: 'autopilot', revision: 0, confirmed: true },
    headers: { origin: new URL(page.url()).origin }
  })
  expect(on.ok()).toBe(true)
  await page.goto('/home')
  await expect(turnOff).toBeVisible()
  await expect(page.getByText('Manual', { exact: true })).toHaveCount(0)
  // The five steps; the first is counted from the past campaigns.
  const steps = autopilot.getByRole('list', {
    name: 'How I run your campaigns'
  })
  await expect(steps).toContainText('4 read', { timeout: 30_000 })
  await expect(steps.getByRole('listitem')).toHaveCount(5)
  // One question, and no old draft is put in front of him.
  await expect(autopilot).toContainText('Shall I take over?')
  await expect(autopilot).toContainText('Your 3 old drafts are not sent.')
  await expect(page.locator('iframe')).toHaveCount(0)
  await shot('0-take-over')
  await autopilot.getByRole('button', { name: 'Show me the drafts' }).click()
  await expect(autopilot).toContainText('Shall I send it?')
  await expect(autopilot).toContainText('2 more')
  await expect(
    page
      .frameLocator('iframe')
      .getByRole('heading', { name: 'The apron is back' })
  ).toBeVisible()
  if (process.env.AUTOPILOT_SHOTS) {
    await autopilot.scrollIntoViewIfNeeded()
    await page.waitForTimeout(1500)
  }
  // The email is on the left, the questions in a phone-width column beside it.
  const email = (await page
    .getByRole('region', { name: 'The email' })
    .boundingBox())!
  const ask = (await autopilot
    .getByRole('article', { name: 'The apron is back' })
    .boundingBox())!
  expect(ask.x).toBeGreaterThan(email.x + email.width)
  expect(ask.width).toBeLessThan(400)
  await shot('1-first-draft')
  // He changes a design by talking to GROS, over the same page.
  await autopilot.getByRole('button', { name: 'Change the design' }).click()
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
  await autopilot.getByRole('button', { name: 'Yes, send it' }).click()

  // The second has no audience: it can be kept, with his wish.
  const second = autopilot.getByRole('article', { name: 'A gift for bakers' })
  await expect(second).toBeVisible()
  await expect(
    second.getByRole('button', { name: 'Yes, send it' })
  ).toHaveCount(0)
  expect((await allowed()).data).toEqual([drafts.data![0]!.id])
  await shot('2-second-draft')
  await expect(
    second.getByRole('button', { name: 'Make it new' })
  ).toBeVisible()
  // What he types goes to paid AI, which is off here: his wish is sent as the
  // chat sends it after GROS heard "make it about the Bread Bag".
  const kept = await page.request.post('/api/v1/autopilot', {
    data: {
      op: 'answer',
      card: drafts.data![1]!.id,
      title: 'A gift for bakers',
      choice: 'keep',
      wish: 'Make it about the Bread Bag'
    },
    headers: { origin: new URL(page.url()).origin }
  })
  expect(kept.ok()).toBe(true)
  await page.reload()
  const third = autopilot.getByRole('article', { name: 'Summer table ideas' })
  await expect(third).toBeVisible()

  // An answer can be taken back.
  // A press right after the reload can come before the page listens.
  const first = autopilot.getByRole('article', { name: 'The apron is back' })
  await expect(async () => {
    await autopilot
      .getByRole('button', { name: 'Do not send The apron is back' })
      .click({ timeout: 1_000 })
      .catch(() => undefined)
    await expect(first).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
  expect((await allowed()).data).toEqual([])
  await autopilot.getByRole('button', { name: 'Yes, send it' }).click()
  await expect(third).toBeVisible()

  // GROS plans only for a store it can make emails for: his Claude is connected.
  ok(
    await service.from('client_design_credentials').insert({
      tenant_id: tenant.id,
      actor_id: actor.id,
      refresh_expires: new Date(Date.now() + 86_400_000).toISOString()
    })
  )
  // The last one is skipped; then GROS goes on without another question.
  await third.getByRole('button', { name: 'Skip it' }).click()
  await expect(steps).toBeVisible()
  // The coming campaigns stand beside the chat, not in it.
  const coming = page.getByRole('region', { name: 'Coming up' })
  await expect(coming.getByRole('listitem').first()).toBeVisible()
  const chatBox = (await autopilot.boundingBox())!
  expect((await coming.boundingBox())!.x).toBeGreaterThan(
    chatBox.x + chatBox.width
  )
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
  await expect(coming.getByText('The apron is back')).toBeVisible()
  await expect(steps).toContainText('Switched off for now')
  const stop = coming.getByRole('button', {
    name: 'Do not send A gift for bakers'
  })
  await expect(stop).toBeVisible({ timeout: 30_000 })
  await shot('3-coming')

  // AUTO-RELOOK-001: he schedules a campaign by hand in Klaviyo, on a day
  // where GROS has one. His stays, and the plan changes around it.
  const clash = planned.find((i) => i.day > day(3))!
  const history = await service
    .from('klaviyo_history')
    .select('snapshot')
    .eq('tenant_id', tenant.id)
    .single()
  ok(
    await service
      .from('klaviyo_history')
      .update({
        snapshot: {
          ...(history.data!.snapshot as object),
          scheduled: [
            {
              id: 'HandMsg',
              campaignId: 'HandCamp',
              subject: 'Our studio sale',
              sendAt: `${clash.day}T04:15:00Z`,
              date: clash.day,
              audienceIds: ['Engaged90'],
              offer: false
            }
          ]
        }
      })
      .eq('tenant_id', tenant.id)
  )
  // An answer about a draft starts the next visit at once.
  const again = await page.request.post('/api/v1/autopilot', {
    data: {
      op: 'answer',
      card: drafts.data![2]!.id,
      title: 'Summer table ideas',
      choice: 'keep',
      wish: 'Make it about the Linen Tea Towel'
    },
    headers: { origin: new URL(page.url()).origin }
  })
  expect(again.ok()).toBe(true)
  await expect
    .poll(
      async () =>
        (
          await service
            .from('autopilot_items')
            .select('title,day')
            .eq('tenant_id', tenant.id)
            .eq('answer', 'replaced')
        ).data,
      { timeout: 60_000 }
    )
    .toEqual([{ title: clash.title, day: clash.day }])
  await page.reload()
  await expect(autopilot).toContainText('You added “Our studio sale”.', {
    timeout: 20_000
  })
  const changed = autopilot.getByRole('list', { name: 'What I changed' })
  await expect(changed).toContainText(clash.title)
  await expect(changed).toContainText('Same day as your campaign')
  await shot('3b-after-his-change')

  // He stops one right there.
  await stop.click()
  await expect(stop).toHaveCount(0)

  // Plan my month begins its chat in its own window.
  const month = await owner.rpc('begin_gros_turn', {
    t: tenant.id,
    request: crypto.randomUUID(),
    question:
      'Plan my campaigns for March\n\n⟦GROS context⟧\nHelp me plan campaigns for 2027-03.'
  })
  expect(month.error).toBeNull()

  // He types like to a person; the chat is then one of his past chats.
  await page.getByLabel('Your question').fill('How did the apron email do?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page).toHaveURL(/\/home\?chat=/)
  await page.getByRole('link', { name: 'New chat', exact: true }).click()
  await expect(
    page
      .getByRole('navigation', { name: 'Conversations' })
      .getByRole('link', { name: 'How did the apron email do?' })
  ).toBeVisible()
  // Autopilot is the first chat; one a campaign window began is not listed.
  const talks = page.getByRole('navigation', { name: 'Conversations' })
  await expect(talks.getByRole('link').first()).toHaveText('Autopilot')
  await expect(talks.getByRole('link', { name: 'Autopilot' })).toHaveAttribute(
    'aria-current',
    'page'
  )
  await expect(talks.getByRole('link', { name: /Plan my camp/ })).toHaveCount(0)
  await shot('4-past-chats')
  if (process.env.AUTOPILOT_SHOTS) {
    await page.goto('/home')
    await expect(coming).toBeVisible()
    await page.waitForTimeout(1500)
    await page.screenshot({
      path: `${process.env.AUTOPILOT_SHOTS}/5-home.png`,
      fullPage: true,
      style: 'nextjs-portal { display: none }'
    })
    await page.setViewportSize({ width: 1280, height: 620 })
    await shot('6-small')
    await page.setViewportSize({ width: 1470, height: 775 })
  }

  // The way to stop it is in the chat, and it is asked once.
  await turnOff.click()
  await page.getByRole('button', { name: 'Keep it on' }).click()
  await turnOff.click()
  await turnOff.click()
  await expect(turnOff).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'What should we work on?' })
  ).toBeVisible()
  const mode = await service
    .from('campaign_controls')
    .select('mode')
    .eq('tenant_id', tenant.id)
    .single()
  expect(mode.data?.mode).toBe('manual')
})
