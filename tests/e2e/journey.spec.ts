import { randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { newOwner } from './new-owner'

// A key in Klaviyo's format; the fake adapter connects it to sample data.
const sampleKey = () =>
  `pk_${randomBytes(24).toString('base64url').replace(/[-_]/g, 'x').slice(0, 30)}`

test('FLOW-101 Flows asks for Klaviyo, then shows the journey and both sides of a split', async ({
  page
}) => {
  await newOwner(page, { prefix: 'journey', name: 'Journey studio' })
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Flows', exact: true })
    .click()
  await expect(page).toHaveURL(/\/journey$/)
  await expect(
    page.getByRole('heading', { name: 'Connect Klaviyo first' })
  ).toBeVisible()

  await page.goto('/settings#klaviyo')
  const card = page.getByRole('region', { name: 'Klaviyo', exact: true })
  await card.getByLabel('Private API key', { exact: true }).fill(sampleKey())
  await card.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    card.getByText(/Klaviyo connected with sample data/)
  ).toBeVisible()

  await page.goto('/journey')
  await expect(page.getByText('Sample data, not your store')).toBeVisible()
  await expect(page.getByText('Checkout reminder (Jan)')).toBeVisible()

  // FLOW-110: the popup that is live on the website.
  await page
    .getByRole('group', { name: 'Customer journey' })
    .getByRole('button', { name: /^Visitors.*1 popup live/ })
    .click()
  await expect(page.getByText('Get 10% off your first mat')).toBeVisible()

  await page
    .getByRole('group', { name: 'Customer journey' })
    .getByRole('button', { name: /First-time buyers/ })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Flows for first-time buyers' })
  ).toBeVisible()
  await page
    .getByRole('link', { name: /^See flow/ })
    .first()
    .click()
  await expect(
    page.getByRole('heading', { name: 'Post purchase v3', level: 1 })
  ).toBeVisible()

  // FLOW-123: what the flow did, and its first message, in the chosen days.
  const results = page.getByRole('region', { name: 'Flow results' })
  await expect(results.getByText('1,002')).toBeVisible()
  const sequence = page.getByRole('list', { name: 'Sequence' })
  await expect(sequence.getByText('510 sent · 12% clicked')).toBeVisible()
  await results.getByRole('link', { name: '7 days' }).click()
  await expect(page).toHaveURL(/days=7/)
  await expect(sequence.getByText('119 sent')).toBeVisible()
  if (process.env.FLOW_SHOTS)
    await page.screenshot({ path: `${process.env.FLOW_SHOTS}/f123.png` })

  const split = page.getByRole('group', { name: 'Includes Bench mat?' })
  await split.getByRole('link', { name: 'No', exact: true }).click()
  await expect(
    page.frameLocator('iframe').getByRole('heading', {
      name: 'Get more from your gear'
    })
  ).toBeVisible()
  // The other side's own split is gone from this path.
  await expect(
    page.getByRole('group', { name: 'Ordered since this started?' })
  ).toHaveCount(0)

  // Nothing is wider than the screen, on a phone too.
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)

  // Back opens the group the flow was opened from.
  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Flows for first-time buyers' })
  ).toBeVisible()
  // FLOW-ONE-001: the numbers open above the journey, for the days asked.
  await expect(page.getByText('$8,821')).toHaveCount(0)
  await page.getByRole('link', { name: '30 days', exact: true }).click()
  await page.getByRole('button', { name: 'Numbers', exact: true }).click()
  await expect(page.getByText('$8,821')).toBeVisible()
  await page.getByRole('link', { name: '90 days', exact: true }).click()
  await expect(page).toHaveURL(/days=90/)
  await expect(page.getByText('Sales from flows, last 90 days')).toBeVisible()
  await expect(page.getByText('$8,821')).toHaveCount(0)
  // FLOW-FIND-001: the drafts and the search, kept on the way back.
  await page.getByRole('button', { name: 'Show all' }).click()
  await page.getByRole('button', { name: /^Draft \d/ }).click()
  await expect(page.getByRole('heading', { name: 'All flows' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search flows' }).fill('comeback')
  await expect(page.getByRole('link', { name: /^See flow/ })).toHaveCount(1)
  await page.getByRole('link', { name: 'See flow comeback test' }).click()
  await expect(page).toHaveURL(/\/journey\/FlwWin/)
  await page.goBack()
  await expect(page).toHaveURL(/days=90&show=draft&find=comeback/)
  // FLOW-BACK-001: the flow's own Back returns there too.
  await page.getByRole('link', { name: 'See flow comeback test' }).click()
  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(/\/journey\?.*days=90&show=draft&find=comeback/)
  await expect(page.getByRole('link', { name: /^See flow/ })).toHaveCount(1)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)

  await page.getByRole('link', { name: /^Setup/ }).click()
  await expect(
    page.getByRole('heading', { name: '5 signals are missing' })
  ).toBeVisible()
  await expect(page.getByText('Connect your shipping app')).toBeVisible()
  await page.getByRole('button', { name: /^Check now/ }).click()
  await expect(page.getByText(/^Not in Klaviyo yet/)).toBeVisible()
})

test('FLOW-105 the owner browses templates and chooses a design pack', async ({
  page
}) => {
  const owner = await newOwner(page, { prefix: 'packs', name: 'Pack studio' })
  // The old address of the templates opens their window (FLOW-ONE-001).
  await page.goto('/journey/templates')
  await expect(page).toHaveURL(/\/journey\?add=all$/)
  await page
    .getByRole('dialog', { name: 'Add new flow' })
    .getByRole('button', { name: 'Close' })
    .click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add new flow' }).click()
  const library = page.getByRole('dialog', { name: 'Add new flow' })
  const cards = library.getByRole('button', { name: /^See template: / })
  await expect(cards).toHaveCount(29)
  // GROS's own examples, never a store's emails (FLOW-LIB-001).
  await expect(library.locator('img, iframe')).toHaveCount(0)
  await library
    .getByRole('group', { name: 'Kind of flow' })
    .getByRole('button', { name: 'Welcome', exact: true })
    .click()
  await expect(cards).toHaveCount(3)
  // The search looks through every kind (FLOW-LIB-002).
  const search = library.getByRole('searchbox', { name: 'Search templates' })
  await search.fill('back in stock')
  await expect(cards).toHaveCount(1)
  await search.fill('')
  await expect(cards).toHaveCount(3)
  await library
    .getByRole('button', { name: 'See template: Welcome, brand story' })
    .click()
  await expect(library.getByText('Hello, good to meet you')).toBeVisible()
  // Without Klaviyo there is nothing to build into: the flow asks for it.
  await expect(
    library.getByRole('link', { name: 'Connect Klaviyo' })
  ).toBeVisible()
  await library.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('link', { name: 'Design pack', exact: true }).click()
  await expect(
    page.getByText(/^Choose the one that feels like your brand/)
  ).toBeVisible()
  await page.getByRole('button', { name: /^Bold/ }).click()
  await page.getByRole('button', { name: 'Use this pack: Bold' }).click()
  await expect(
    page.getByText('Flows you build from now on use Bold.')
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Bold', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Bold Your pack' })
  ).toBeVisible()
  const saved = await owner
    .from('journey_settings' as never)
    .select('design_pack')
    .single()
  expect(saved.data).toEqual({ design_pack: 'bold' })
  // Another choice takes its place, and the page keeps it.
  await page.getByRole('button', { name: /^Clean/ }).click()
  await page.getByRole('button', { name: 'Use this pack: Clean' }).click()
  await expect(
    page.getByText('Flows you build from now on use Clean.')
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Clean', exact: true })
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Clean', exact: true })
  ).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)
})

test('FLOW-102 the owner builds Left a cart, sees each email, and deletes it', async ({
  page
}) => {
  const owner = await newOwner(page, {
    prefix: 'flow-build',
    name: 'Flow studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  await page.goto('/settings#klaviyo')
  const card = page.getByRole('region', { name: 'Klaviyo', exact: true })
  await card.getByLabel('Private API key', { exact: true }).fill(sampleKey())
  await card.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    card.getByText(/Klaviyo connected with sample data/)
  ).toBeVisible()

  // A sample store is told why it cannot build; nothing is made.
  await page.goto('/journey')
  const build = page.getByRole('button', { name: 'Build it: Left a cart' })
  await build.click()
  await page.getByRole('button', { name: /^Use this template/ }).click()
  await expect(
    page.getByText(
      'This is a sample store. Connect your Klaviyo account to build a flow.'
    )
  ).toBeVisible()

  // The flow as the Build click makes it for a live store, with the first
  // email designed and the second still waiting.
  const made = await owner.rpc(
    'begin_journey_flow' as never,
    {
      t: tenant.id,
      request: randomUUID(),
      flow_kind: 'cart',
      steps: [
        { reference: randomUUID(), waitHours: 1 },
        { reference: randomUUID(), waitHours: 24 }
      ]
    } as never
  )
  expect(made.error).toBeNull()
  const flow = made.data as unknown as string
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  const emails = await owner
    .from('journey_flow_messages' as never)
    .select('position,campaign_id')
    .eq('flow_id', flow)
    .order('position')
  const [first, second] = emails.data as unknown as {
    campaign_id: string
  }[]
  const subject = 'Still thinking it over?'
  // The owner's Claude claims the first email and saves it, as the
  // connector does.
  const actor = (await owner.auth.getUser()).data.user!.id
  const lease = randomUUID()
  const job = { t: tenant.id, actor, job: first!.campaign_id }
  const claimed = await service.rpc(
    'client_design_claim' as never,
    {
      ...job,
      p_lease: lease,
      p_playbook: { version: 'test', text: 'Fixture' }
    } as never
  )
  expect(claimed.error).toBeNull()
  const saved = await service.rpc(
    'client_design_submit' as never,
    {
      ...job,
      p_lease: lease,
      p_version: 1,
      p_digest: 'a'.repeat(64),
      p_design: {},
      p_qa: { passed: true, issues: [] },
      p_draft: {
        subject,
        preview: 'Your cart is saved',
        html: '<main style="font:20px Georgia;padding:40px"><h1>Your cart is saved</h1><p>You left <span data-gros-cart="name">Bench mat</span> behind.</p><p data-gros-cart="price">$48.00</p><a data-gros-cart="link" href="https://store.example/products/bench-mat">Back to your cart</a></main>',
        links: []
      },
      p_phone: `${tenant.id}/${first!.campaign_id}/phone.jpg`
    } as never
  )
  expect(saved.error).toBeNull()

  await page.goto('/journey?show=draft')
  await expect(
    page.getByText('GROS is building this: 1 of 2 emails ready')
  ).toBeVisible()
  await expect(build).toHaveCount(0)
  await page.getByRole('link', { name: 'See flow Left a cart' }).click()
  await expect(
    page.getByRole('heading', { name: 'Left a cart', level: 1 })
  ).toBeVisible()

  // Continue reopens only the unfinished email.
  const go = page.getByRole('link', { name: 'Continue in Claude' })
  const href = decodeURIComponent((await go.getAttribute('href'))!)
  expect(href).toContain(second!.campaign_id)
  expect(href).not.toContain(first!.campaign_id)
  const steps = page.getByRole('list', { name: 'Sequence' })
  await expect(steps.getByRole('link')).toHaveCount(2)
  await expect(
    steps.getByRole('link', { name: /Day 1: Common doubts, Waiting/ })
  ).toHaveAttribute('aria-current', 'true')

  await steps
    .getByRole('link', { name: new RegExp(subject.slice(0, 12)) })
    .click()
  await expect(
    page
      .frameLocator('iframe[title="Still thinking it over?"]')
      .getByText('Bench mat')
  ).toBeVisible()
  await page.getByRole('link', { name: 'Without product details' }).click()
  const plain = page.frameLocator('iframe[title="Still thinking it over?"]')
  await expect(plain.getByText('You left your item behind.')).toBeVisible()
  await expect(plain.getByText('$48.00')).toHaveCount(0)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)

  // FLOW-107: the owner asks for a change; their Claude makes it; it can be
  // undone.
  const box = page.getByLabel('Message GROS')
  await page.getByRole('button', { name: 'Bigger photo' }).click()
  await expect(box).toHaveValue('Bigger photo')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const asked = page.getByRole('log', { name: 'Conversation' })
  await expect(asked.getByText('Bigger photo')).toBeVisible()
  await expect(
    asked.getByText('Got it. Your Claude makes this change.')
  ).toBeVisible()
  await expect(box).toHaveValue('')
  await expect(
    page.getByRole('link', { name: 'Make the change in Claude' })
  ).toBeVisible()
  const again = randomUUID()
  const reclaimed = await service.rpc(
    'client_design_claim' as never,
    {
      ...job,
      p_lease: again,
      p_playbook: { version: 'test', text: 'Fixture' }
    } as never
  )
  expect(reclaimed.error).toBeNull()
  const changed = await service.rpc(
    'client_design_submit' as never,
    {
      ...job,
      p_lease: again,
      p_version: 2,
      p_digest: 'b'.repeat(64),
      p_design: {},
      p_qa: { passed: true, issues: [] },
      p_draft: {
        subject: 'Your mat, up close',
        preview: 'Your cart is saved',
        html: '<main><h1>Up close</h1></main>',
        links: []
      },
      p_phone: `${tenant.id}/${first!.campaign_id}/phone-2.jpg`
    } as never
  )
  expect(changed.error).toBeNull()
  await page.reload()
  await expect(asked.getByText('Done. The new design is saved.')).toBeVisible()
  await expect(
    page.getByText('Your mat, up close', { exact: true }).last()
  ).toBeVisible()
  await page.getByRole('button', { name: 'Undo: Bigger photo' }).click()
  await expect(asked.getByText('Taken back')).toBeVisible()
  await expect(page.getByText('Your mat, up close')).toHaveCount(0)
  await expect(page.getByText(subject, { exact: true }).last()).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)

  // A flow email is never a campaign.
  await page.goto('/plan?view=list')
  await expect(
    page.getByRole('heading', { name: 'Campaigns', level: 1 })
  ).toBeVisible()
  await expect(page.getByText(subject)).toHaveCount(0)

  await page.goto(`/journey/built/${flow}`)
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page).toHaveURL(/\/journey$/)
  await expect(build).toBeVisible()
  await page.goto(`/journey/built/${flow}`)
  await expect(
    page.getByText(/could not be found|not found/i).first()
  ).toBeVisible()

  // FLOW-108: another kind of flow, with its own words and times.
  const browse = await owner.rpc(
    'begin_journey_flow' as never,
    {
      t: tenant.id,
      request: randomUUID(),
      flow_kind: 'browse',
      steps: [
        { reference: randomUUID(), waitHours: 2 },
        { reference: randomUUID(), waitHours: 48 }
      ]
    } as never
  )
  expect(browse.error).toBeNull()
  await page.goto(`/journey/built/${browse.data as unknown as string}`)
  await expect(
    page.getByRole('heading', { name: 'Browsed and left', level: 1 })
  ).toBeVisible()
  await expect(page.getByText('Someone views a product')).toBeVisible()
  await expect(
    steps.getByRole('link', { name: /2 hours: The product they looked at/ })
  ).toBeVisible()
  await expect(
    steps.getByRole('link', { name: /Day 2: Why people choose this store/ })
  ).toBeVisible()
})

test('FLOW-109 a Welcome flow starts from a list and has three emails', async ({
  page
}) => {
  const owner = await newOwner(page, {
    prefix: 'flow-welcome',
    name: 'Welcome studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const welcome = await owner.rpc(
    'begin_journey_flow' as never,
    {
      t: tenant.id,
      request: randomUUID(),
      flow_kind: 'welcome',
      steps: [
        { reference: randomUUID(), waitHours: 0 },
        { reference: randomUUID(), waitHours: 48 },
        { reference: randomUUID(), waitHours: 96 }
      ]
    } as never
  )
  expect(welcome.error).toBeNull()
  await page.goto(`/journey/built/${welcome.data as unknown as string}`)
  await expect(
    page.getByRole('heading', { name: 'Welcome', level: 1 })
  ).toBeVisible()
  await expect(page.getByText('Someone joins your list')).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Now: Hello, and what this store/ }).first()
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Day 4: What to try first/ }).first()
  ).toBeVisible()
})

test('FLOW-110 a Thank you flow starts with an order and has three emails', async ({
  page
}) => {
  const owner = await newOwner(page, {
    prefix: 'flow-thanks',
    name: 'Thanks studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const thanks = await owner.rpc(
    'begin_journey_flow' as never,
    {
      t: tenant.id,
      request: randomUUID(),
      flow_kind: 'order',
      steps: [
        { reference: randomUUID(), waitHours: 0 },
        { reference: randomUUID(), waitHours: 96 },
        { reference: randomUUID(), waitHours: 336 }
      ]
    } as never
  )
  expect(thanks.error).toBeNull()
  await page.goto(`/journey/built/${thanks.data as unknown as string}`)
  await expect(
    page.getByRole('heading', { name: 'Thank you', level: 1 })
  ).toBeVisible()
  await expect(page.getByText('Someone places their first order')).toBeVisible()
  await expect(
    page.getByText(
      'Stops when they order again, cancel the order or get a refund'
    )
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Now: Thank you for the order/ }).first()
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Day 14: How is it going/ }).first()
  ).toBeVisible()
})

test('FLOW-111 Last try waits half a year and shows it', async ({ page }) => {
  const owner = await newOwner(page, {
    prefix: 'flow-last',
    name: 'Last try studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const last = await owner.rpc(
    'begin_journey_flow' as never,
    {
      t: tenant.id,
      request: randomUUID(),
      flow_kind: 'lasttry',
      steps: [
        { reference: randomUUID(), waitHours: 4320 },
        { reference: randomUUID(), waitHours: 4656 }
      ]
    } as never
  )
  expect(last.error).toBeNull()
  await page.goto(`/journey/built/${last.data as unknown as string}`)
  await expect(
    page.getByRole('heading', { name: 'Last try', level: 1 })
  ).toBeVisible()
  await expect(page.getByText('Stops when they order again')).toBeVisible()
  await expect(
    page.getByText('Only for people who agreed to marketing emails')
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Day 180: It has been a while/ }).first()
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Day 194: One good reason/ }).first()
  ).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)
})

test('FLOW-114 a back in stock flow and a best customer flow say when they send', async ({
  page
}) => {
  const owner = await newOwner(page, {
    prefix: 'flow-places',
    name: 'Places studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const build = async (kind: string) => {
    const made = await owner.rpc(
      'begin_journey_flow' as never,
      {
        t: tenant.id,
        request: randomUUID(),
        flow_kind: kind,
        steps: [{ reference: randomUUID(), waitHours: 0 }]
      } as never
    )
    expect(made.error).toBeNull()
    await page.goto(`/journey/built/${made.data as unknown as string}`)
  }
  await build('restock')
  await expect(
    page.getByRole('heading', { name: 'Back in stock', level: 1 })
  ).toBeVisible()
  await expect(
    page.getByText('Someone asks for a sold-out product')
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Back in stock: It is back/ }).first()
  ).toBeVisible()
  // Nothing takes a person out of it, so nothing is said about that.
  await expect(page.getByText(/^Stops when/)).toHaveCount(0)
  await expect(
    page.getByText('Only for people who agreed to marketing emails')
  ).toBeVisible()

  await build('best')
  await expect(
    page.getByRole('heading', { name: 'Best customer thank you', level: 1 })
  ).toBeVisible()
  await expect(
    page.getByText('Someone places a third order or a later one')
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Now: A real thank you/ }).first()
  ).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)
})

test('FLOW-115 a flow with texts shows each text as a phone does', async ({
  page
}) => {
  const owner = await newOwner(page, {
    prefix: 'flow-texts',
    name: 'Texts studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const made = await owner.rpc(
    'begin_journey_flow' as never,
    {
      t: tenant.id,
      request: randomUUID(),
      flow_kind: 'welcome',
      steps: [
        { reference: randomUUID(), waitHours: 0 },
        {
          reference: randomUUID(),
          waitHours: 0,
          waitMinutes: 10,
          channel: 'text'
        },
        { reference: randomUUID(), waitHours: 48 },
        { reference: randomUUID(), waitHours: 120, channel: 'text' }
      ]
    } as never
  )
  expect(made.error).toBeNull()
  const flow = made.data as unknown as string
  const texts = await owner
    .from('journey_flow_messages' as never)
    .select('campaign_id')
    .eq('flow_id', flow)
    .eq('position', 2)
    .single()
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  // The owner's Claude claims the text and saves its words.
  const lease = randomUUID()
  const job = {
    t: tenant.id,
    actor: (await owner.auth.getUser()).data.user!.id,
    job: (texts.data as unknown as { campaign_id: string }).campaign_id,
    p_lease: lease
  }
  const claimed = await service.rpc(
    'client_design_claim' as never,
    { ...job, p_playbook: { version: 'text.1', text: 'Fixture' } } as never
  )
  expect(claimed.error).toBeNull()
  const words = 'So glad you are here. Come and see what we make.'
  const saved = await service.rpc(
    'client_design_submit_text' as never,
    { ...job, p_version: 1, p_text: words } as never
  )
  expect(saved.error).toBeNull()

  await page.goto(`/journey/built/${flow}`)
  await expect(
    page.getByText('1 of 4 emails and texts ready', { exact: false })
  ).toBeVisible()
  const steps = page.getByRole('list', { name: 'Sequence' })
  await steps
    .getByRole('link', { name: `Text, 10 min: ${words}, Ready` })
    .click()
  await expect(
    page.getByRole('heading', { name: '10 min, text' })
  ).toBeVisible()
  await expect(page.getByText(/Reply STOP to opt out/)).toBeVisible()
  await page.getByRole('button', { name: 'Make it friendlier' }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(
    page.getByRole('link', { name: 'Make the change in Claude' })
  ).toHaveAttribute('href', /submit_text/)
  // The other text still waits for Claude.
  await steps
    .getByRole('link', { name: /^Text, Day 5: A good place to start/ })
    .click()
  await expect(
    page.getByRole('link', { name: 'Open this text in Claude' })
  ).toBeVisible()

  // FLOW-118: another time, and a message out of the flow, at once.
  const box = page.getByLabel('Message GROS')
  const ask = page.getByRole('button', { name: 'Send', exact: true })
  await box.fill('Send the second text after 1 day')
  await ask.click()
  await expect(
    page.getByText(/Text 2 has to go out later than Email 2/)
  ).toBeVisible()
  await expect(box).toHaveValue('Send the second text after 1 day')
  await box.fill('Send the second text after 6 days')
  await ask.click()
  await expect(
    steps.getByRole('link', { name: /^Text, Day 6: A good place to start/ })
  ).toBeVisible()
  const log = page.getByRole('log', { name: 'Conversation' })
  await expect(
    log.getByText('Done. Text 2 goes out after 6 days. Before: after 5 days.')
  ).toBeVisible()
  await box.fill('Remove this text')
  await ask.click()
  await expect(steps.getByRole('link')).toHaveCount(3)
  await expect(log.getByText('Done. Text 2 is out of this flow.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo: Remove this text' }).click()
  await expect(steps.getByRole('link')).toHaveCount(4)
  await expect(
    steps.getByRole('link', { name: /^Text, Day 6: A good place to start/ })
  ).toBeVisible()

  // FLOW-121: one more message, where its time puts it, and out again.
  await box.fill('Add a text after 4 days about how we started')
  await ask.click()
  await expect(steps.getByRole('link')).toHaveCount(5)
  await expect(steps.getByRole('link').nth(3)).toHaveAccessibleName(
    /^Text, Day 4: How we started, Waiting for your Claude/
  )
  await expect(
    log.getByText(
      'Done. Text 2 is new in this flow. It goes out after 4 days, and your Claude makes it.'
    )
  ).toBeVisible()
  await log.getByRole('link', { name: 'Open text 2' }).click()
  await expect(page).toHaveURL(/email=5$/)
  await expect(page.getByText('About text 2')).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Open this text in Claude' })
  ).toBeVisible()
  await page
    .getByRole('button', {
      name: 'Undo: Add a text after 4 days about how we started'
    })
    .click()
  await expect(steps.getByRole('link')).toHaveCount(4)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)
})
