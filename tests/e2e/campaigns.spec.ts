import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { newOwner } from './new-owner'

test('Steal Check opens the exact Claude job and Campaigns can remove an unsent row', async ({
  page,
  context
}) => {
  const owner = await newOwner(page, {
    prefix: 'steal-check',
    name: 'Steal fixture'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  const draft = {
    tenant_id: tenant.id,
    created_by: actor.id,
    planned_at: '2027-01-20T12:00:00Z',
    timezone: 'UTC',
    channel: 'email_design'
  }
  expect(
    (
      await service.from('campaigns').insert([
        {
          ...draft,
          title: 'Remove this fixture draft',
          delivery_state: 'not_ready'
        },
        { ...draft, title: 'Protected fixture send', delivery_state: 'sent' }
      ])
    ).error
  ).toBeNull()
  const reference = randomUUID(),
    job = randomUUID(),
    setup = randomUUID()
  let submitted = false
  await page.route('**/api/v1/campaign-setups', async (route) => {
    const request = route.request().postDataJSON()
    const row = { id: setup, revision: 1, state: 'draft', input: request.input }
    if (request.op === 'options')
      return route.fulfill({
        json: {
          options: {
            timezone: 'UTC',
            products: [{ id: 'fixture', title: 'Fixture balm' }],
            audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
            offers: []
          }
        }
      })
    if (request.op === 'save') return route.fulfill({ json: { setup: row } })
    if (request.op === 'preview')
      return route.fulfill({ json: { preview: {} } })
    if (request.op === 'build') {
      submitted = true
      return route.fulfill({
        json: {
          result: {
            jobs: [{ id: job, index: 0, kind: 'reference' }],
            plannedSms: 0
          }
        }
      })
    }
    return route.abort()
  })
  await context.route('https://claude.ai/**', (route) =>
    route.fulfill({ body: 'Claude test destination' })
  )
  await page.goto(
    `/plan?month=2027-01&mode=single&date=2027-01-21&reference=${reference}`
  )
  const check = page.getByRole('dialog', { name: 'Steal this email' })
  await expect(
    check.getByRole('list', { name: 'Steal design progress' })
  ).toBeVisible()
  await expect(check.getByRole('region', { name: 'Your email' })).toContainText(
    'Yet to be built'
  )
  await expect(
    check.getByRole('button', { name: 'Keep it on schedule' })
  ).toBeEnabled()
  expect(submitted).toBe(false)
  const popupPromise = page.waitForEvent('popup')
  await check.getByRole('button', { name: 'Design it right now' }).click()
  const claude = await popupPromise
  await claude.waitForURL(/https:\/\/claude\.ai\/new\?q=/)
  expect(new URL(claude.url()).searchParams.get('q')).toContain(job)
  const handoff = page.getByRole('dialog', { name: 'Claude is opening' })
  await expect(handoff).toBeVisible()
  await expect(handoff.getByRole('button', { name: 'Got it' })).toBeVisible()
  await expect(handoff.getByText(/message set up/)).toHaveCount(0)
  await expect(check).toHaveCount(0)
  await claude.close()

  await page.goto('/plan?month=2027-01&view=list')
  const list = page.getByRole('region', { name: 'Campaign list' })
  await expect(
    list.getByRole('button', { name: /Protected fixture send/ })
  ).toBeVisible()
  await expect(
    list.getByRole('button', { name: 'Delete Protected fixture send' })
  ).toHaveCount(0)
  await list
    .getByRole('button', { name: 'Delete Remove this fixture draft' })
    .click()
  const confirmation = page.getByRole('dialog', { name: 'Delete campaign?' })
  await expect(confirmation).toBeVisible()
  const centerOffset = await confirmation.evaluate((dialog) => {
    const { left, top, width, height } = dialog.getBoundingClientRect()
    return {
      x: left + width / 2 - window.innerWidth / 2,
      y: top + height / 2 - window.innerHeight / 2
    }
  })
  expect(Math.abs(centerOffset.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(centerOffset.y)).toBeLessThanOrEqual(1)
  await confirmation.getByRole('button', { name: 'Delete campaign' }).click()
  await expect(list.getByText('Remove this fixture draft')).toHaveCount(0)
  await page.reload()
  await expect(list.getByText('Remove this fixture draft')).toHaveCount(0)
  await expect(list.getByText('Protected fixture send')).toBeVisible()
})

test('Campaigns follows the reference calendar, List and New flows', async ({
  page
}) => {
  await newOwner(page, { prefix: 'campaigns', name: 'Campaign studio' })
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Campaigns', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Campaigns', level: 1 })
  ).toBeAttached()
  const view = page.getByRole('group', { name: 'Campaign view' })
  await expect(
    page.getByRole('region', { name: 'Month calendar' })
  ).toBeVisible()
  await view.getByRole('button', { name: 'List', exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'Campaign list' })
  ).toBeVisible()
  await view.getByRole('button', { name: 'Calendar', exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'Month calendar' })
  ).toBeVisible()

  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'New', exact: true })
    .getByRole('button', { name: 'Send an email' })
    .click()
  const composer = page.getByRole('dialog', {
    name: 'Send an email',
    exact: true
  })
  await composer.getByRole('button', { name: 'Gift cards' }).click()
  await expect(composer.getByLabel('What do you want to send?')).toHaveValue(
    'Gift cards'
  )
  await page.keyboard.press('Escape')
  await expect(composer).toBeHidden()

  const library = page.getByRole('region', { name: 'Launch a sequence' })
  await library.getByRole('button', { name: 'See all' }).click()
  const sequence = page.getByRole('dialog', {
    name: 'Launch a campaign sequence'
  })
  await sequence.getByRole('button', { name: 'See all' }).click()
  await sequence
    .getByRole('searchbox', { name: 'Search sequences' })
    .fill('black friday')
  await expect(
    sequence.getByRole('button', { name: /Black Friday and Cyber Monday/ })
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sequence).toBeHidden()
  for (const [purpose, anchor] of [
    ['Product drop', 'Drop day'],
    ['Restock', 'Restock day'],
    ['Sale', 'Sale starts']
  ]) {
    await library.getByRole('button', { name: purpose, exact: true }).click()
    await expect(
      sequence.getByRole('heading', { name: 'Pick a sequence' })
    ).toBeVisible()
    await sequence.getByRole('button', { name: 'Next', exact: true }).click()
    await sequence.getByRole('radio', { name: /Light/ }).click()
    await expect(
      sequence.getByRole('radio', { name: /Light/ })
    ).toHaveAttribute('aria-checked', 'true')
    await sequence.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(sequence.getByLabel(anchor, { exact: true })).not.toHaveValue(
      ''
    )
    await page.keyboard.press('Escape')
    await expect(sequence).toBeHidden()
  }

  await page
    .getByRole('region', { name: 'Find a campaign design' })
    .getByRole('button', { name: 'See all' })
    .click()
  const gallery = page.getByRole('dialog', { name: 'Steal an email' })
  const search = gallery.getByRole('searchbox', {
    name: 'Search campaign designs'
  })
  await search.fill('no-matching-fixture-campaign')
  await search.press('Enter')
  await expect(gallery.getByText(/No matching designs yet/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(gallery).toBeHidden()

  const day = page
    .getByRole('button', { name: /^Plan a campaign for/ })
    .and(page.locator('button:not(:disabled)'))
    .first()
  await day.click()
  await expect(composer).toBeVisible()
  await expect(page).toHaveURL(/mode=single&date=\d{4}-\d{2}-\d{2}/)
  await page.keyboard.press('Escape')
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})

test('Campaigns keeps calendar context through reload, month planning and brand follow', async ({
  page
}) => {
  await newOwner(page, { prefix: 'campaign-routes', name: 'Campaign routes' })
  await page.goto('/plan?month=2026-12&view=list')
  await expect(
    page.getByRole('button', { name: 'List', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: 'Next month' }).click()
  await expect(
    page.getByRole('heading', { name: 'January', exact: true })
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('region', { name: 'Campaign list' })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Plan February', exact: true }).click()
  const monthly = page.getByRole('dialog', {
    name: 'Plan February 2027',
    exact: true
  })
  await expect(
    monthly.getByRole('heading', { name: 'Plan February 2027' })
  ).toBeVisible()
  await monthly.getByRole('button', { name: '2', exact: true }).click()
  await expect(
    monthly.getByRole('button', { name: '2', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await monthly.getByLabel('Add an offer').fill('Free shipping')
  await monthly
    .getByRole('button', { name: 'Plan my month', exact: true })
    .click()
  await expect(page).toHaveURL(/mode=month&date=2027-02-01&chat=[0-9a-f-]+/)
  const conversation = monthly.getByRole('list', { name: 'Messages' })
  await expect(
    conversation.getByText(/Plan my campaigns from 2027-02-01/)
  ).toBeVisible()
  await expect(
    conversation.getByText(/Check existing sends and approved offers/)
  ).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(monthly).toBeHidden()
  await expect(
    page.getByRole('heading', { name: 'February', exact: true })
  ).toBeVisible()
  await page.getByRole('link', { name: 'Previous month' }).click()
  await expect(
    page.getByRole('heading', { name: 'January', exact: true })
  ).toBeVisible()

  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('link', { name: 'Follow a brand', exact: true }).click()
  await expect(page).toHaveURL(/\/plan\/follow\?month=2027-01&view=list/)
  const search = page.getByRole('searchbox', {
    name: 'Search a brand name or website'
  })
  await search.fill('northwind.example')
  await page.getByRole('button', { name: /Preview northwind/i }).click()
  await expect(page.getByRole('heading', { name: /northwind/i })).toBeVisible()
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Following', exact: true })
  ).toBeVisible()
  await page
    .getByRole('link', { name: 'Back to calendar', exact: true })
    .click()
  await expect(
    page.getByRole('region', { name: 'Campaign list' })
  ).toBeVisible()

  await page.goto('/plan/review')
  await expect(
    page.getByRole('heading', { name: 'Review', exact: true })
  ).toBeVisible()
  await expect(page.getByText('No upcoming scheduled campaigns.')).toBeVisible()
})

test('designed email review keeps the GROS conversation and edits in the Campaigns modal', async ({
  page
}, info) => {
  const owner = await newOwner(page, {
    prefix: 'design-review',
    name: 'Design review fixture'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false }
    }
  )
  const id = randomUUID()
  const reference = randomUUID()
  const edits = {
    subject: 'A gift they can choose',
    preview:
      'Let them choose something they’ll love. Their gift card arrives by email and is ready when they are.',
    date: '2027-01-21',
    time: '10:00',
    audience: 'Engaged90',
    links: []
  }
  const email = (headline: string) =>
    `<main style="margin:auto;padding:56px 32px;text-align:center;min-height:840px;background:#f8f0df;color:#291c12;font:24px Georgia"><small>FIXTURE STUDIO</small><h1>${headline}</h1><p>For a gift that always fits.</p></main>`
  expect(
    (
      await service.from('reference_campaigns').insert({
        id,
        tenant_id: tenant.id,
        actor_id: actor.id,
        request_key: randomUUID(),
        reference_id: reference,
        timezone: 'UTC',
        state: 'ready',
        edits,
        draft: {
          subject: edits.subject,
          preview: edits.preview,
          html: email('A gift they can choose'),
          links: []
        }
      })
    ).error
  ).toBeNull()
  let campaign = {
    id,
    revision: 1,
    state: 'ready',
    journey: 'send',
    title: 'Digital gift cards',
    ready: true,
    progress: 'Your email is ready',
    error: null,
    edits,
    timezone: 'UTC',
    sectionLocations: [{ position: 0, label: 'Headline' }],
    reference: {
      id: reference,
      title: 'Gift card reference',
      brand: 'Fixture reference',
      date: '2026-12-20',
      html: email('Still need a gift?'),
      image: null
    },
    image: null,
    phone: null,
    html: email('A gift they can choose'),
    hasDesignEdits: false,
    audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
    schedulingEnabled: false
  }
  const operations: string[] = []
  await page.route('**/api/v1/reference-campaigns', async (route) => {
    const { op, input } = route.request().postDataJSON()
    operations.push(op)
    if (op === 'revise-draft')
      return route.fulfill({
        json: {
          draftRevision: {
            reply: 'I can make the subject shorter.',
            changes: [
              { target: 'subject', position: null, text: 'Send a gift today' }
            ],
            next: null
          }
        }
      })
    if (op === 'save')
      campaign = { ...campaign, edits: input.edits, revision: 2 }
    return route.fulfill({ json: { campaign } })
  })
  await page.goto('/plan?month=2027-01&view=list')
  await page
    .getByRole('button', { name: /Designed email A gift they can choose/ })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Digital gift cards' })
  const chat = dialog.getByRole('region', { name: 'Talk to GROS' })
  await expect(
    dialog.getByRole('list', { name: 'Send an email progress' })
  ).toBeVisible()
  await expect(
    dialog.getByRole('region', { name: 'Selected design' })
  ).toBeVisible()
  await expect(
    dialog.getByRole('region', { name: 'Your brand design' })
  ).toBeVisible()
  await expect(dialog.getByRole('combobox', { name: 'Audience' })).toHaveValue(
    'Engaged90'
  )
  await expect(
    chat.getByRole('textbox', { name: 'Tell GROS what to change' })
  ).toBeVisible()
  if (!info.project.name.startsWith('mobile')) {
    await expect(
      chat.getByRole('textbox', { name: 'Tell GROS what to change' })
    ).toBeInViewport({ ratio: 1 })
    await expect(
      dialog.getByRole('button', { name: 'Add a section' })
    ).toBeInViewport({ ratio: 1 })
  }
  await expect(
    dialog.getByRole('button', { name: 'Approve and schedule' })
  ).toBeDisabled()
  await dialog.screenshot({ path: info.outputPath('campaign-approval.png') })
  await chat.getByRole('button', { name: 'Shorter copy' }).click()
  await chat.getByRole('button', { name: 'Send to GROS' }).click()
  await chat.getByRole('button', { name: 'Apply changes' }).click()
  await expect(
    dialog.getByText('Send a gift today', { exact: true })
  ).toBeVisible()
  await expect(chat.getByText('Your version has been updated.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Add a section' }).click()
  const section = page.getByRole('dialog', { name: 'Add a section' })
  await expect(
    section.getByRole('group', { name: 'Reviews designs' })
  ).toBeVisible()
  await section.getByRole('button', { name: 'Close section editor' }).click()
  await expect(dialog).toBeVisible()
  expect(operations.filter((op) => op !== 'read')).toEqual([
    'revise-draft',
    'save'
  ])
})
