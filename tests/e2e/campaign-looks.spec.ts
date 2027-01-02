import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { newOwner } from './new-owner'

// CAMP-LOOK-001: the list and the calendar say which emails of Klaviyo are
// text and which are designed. Klaviyo is switched off here: what a pull
// would have read is put in the local database.
test.use({ deviceScaleFactor: process.env.LOOK_SHOTS ? 2 : 1 })
test('Text and designed emails look different in the list and on the calendar', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'looks', name: 'Fern & Fold' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  // Last month: every email in it was sent.
  const now = new Date()
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1))
    .toISOString()
    .slice(0, 7)
  const emails = [
    { id: 'LookOne', name: 'Winter balm is back', look: 'design', day: '03' },
    { id: 'LookTwo', name: 'A note from our founder', look: 'text', day: '09' },
    { id: 'LookThree', name: 'Gifts under $30', look: 'design', day: '14' },
    { id: 'LookFour', name: 'Why we stopped using dye', look: null, day: '17' },
    { id: 'LookFive', name: 'One small favor', look: 'text', day: '23' },
    {
      id: 'LookSix',
      name: 'Winter routine: keep it simple this winter with one balm for the face, the hands and the lips, and show people how little they need',
      look: 'text',
      day: '26'
    }
  ]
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
    read_at: now.toISOString(),
    snapshot: {
      currency: 'USD',
      timezone: 'UTC',
      sendsPerWeek: 2,
      usualSendTime: '10:00',
      sent: [],
      scheduled: [],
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
  const campaigns = await service.from('klaviyo_campaigns').insert(
    emails.map((e, i) => ({
      tenant_id: tenant.id,
      message_id: e.id,
      campaign_id: `C${e.id}`,
      status: 'sent',
      name: e.name,
      campaign_name: e.name,
      subject: e.name,
      channel: 'email',
      content_known: true,
      send_at: `${month}-${e.day}T10:00:00Z`,
      results: {
        recipients: 900,
        conversions: 9 + i,
        conversion_value: 310.5 + i * 42
      }
    }))
  )
  expect(campaigns.error).toBeNull()
  const looks = await service
    .from('klaviyo_email_looks')
    .insert(
      emails
        .filter((e) => e.look)
        .map((e) => ({ tenant_id: tenant.id, message_id: e.id, look: e.look }))
    )
  expect(looks.error).toBeNull()

  const shot = async (name: string) => {
    if (process.env.LOOK_SHOTS)
      await page.screenshot({
        path: `${process.env.LOOK_SHOTS}/${name}.png`,
        style: 'nextjs-portal { display: none }'
      })
  }
  await page.setViewportSize({ width: 1470, height: 775 })
  const said = { design: 'Design', text: 'Text' }
  await page.goto(`/plan?month=${month}&view=list`)
  for (const e of emails)
    await expect(
      page.locator('.campaign-list-row').filter({ hasText: e.name })
    ).toContainText(
      // Not read yet: never a guess.
      `${e.name}${e.look ? said[e.look as keyof typeof said] : 'Email'}`
    )
  await shot('1-list')
  await page.goto(`/plan?month=${month}`)
  for (const e of emails)
    await expect(
      page.locator('.campaign-calendar-event').filter({ hasText: e.name })
    ).toContainText(
      `${e.look ? said[e.look as keyof typeof said] : 'Email'} · Sent`
    )
  await shot('2-calendar')

  // CAMP-NAME-001: a name as long as a brief never stretches its day.
  const named = page.locator('.campaign-event-name')
  await expect(named).toHaveCount(emails.length)
  await expect(named.last()).toBeVisible()
  for (const box of await named.all())
    // Three lines of 14px at most.
    expect((await box.boundingBox())!.height).toBeLessThanOrEqual(54)
})
