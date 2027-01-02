import { createHash, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { login } from './accounts'
import { describeSegment, mockSegments } from './describe-segment'
import { newOwner } from './new-owner'
import type { SetupRow } from '@/features/campaign-workspace/setup-contract'

// UI-MODAL-001: the owner never scrolls to find the main button of a window.
const laptops = [
  { width: 1470, height: 775 },
  { width: 1280, height: 620 }
]

/** On top at its centre and at both edges, inside the window. */
async function inView(button: Locator, message: string) {
  await expect(button).toBeVisible()
  await expect
    .poll(
      () =>
        button.evaluate((el) => {
          const box = el.getBoundingClientRect()
          const edge = (
            el.closest('dialog') ?? document.documentElement
          ).getBoundingClientRect()
          return [box.top + 4, box.top + box.height / 2, box.bottom - 4].every(
            (y) =>
              y > Math.max(0, edge.top) &&
              y < Math.min(innerHeight, edge.bottom) &&
              el.contains(
                document.elementFromPoint(box.left + box.width / 2, y)
              )
          )
        }),
      { message }
    )
    .toBe(true)
}

async function seesButton(page: Page, dialog: Locator, name: string | RegExp) {
  for (const size of laptops) {
    await page.setViewportSize(size)
    const button = dialog.getByRole('button', { name, exact: true }).last()
    const close = dialog.getByRole('button', { name: 'Close campaign planner' })
    // Wherever the window is scrolled to, both stay in view.
    for (const place of ['bottom', 'top'] as const) {
      await dialog.evaluate(
        (el, to) => el.scrollTo(0, to === 'top' ? 0 : el.scrollHeight),
        place
      )
      await inView(button, `${name} at ${size.width}×${size.height}, ${place}`)
      await inView(close, `Close at ${size.width}×${size.height}, ${place}`)
    }
  }
  await page.setViewportSize(laptops[0]!)
}

test('every step of the campaign windows shows its main button without scrolling', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'modal', name: 'Modal studio' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  // Six followed-brand emails, so the design gallery is taller than a laptop.
  const mark = randomUUID()
  const capture = await service
    .from('competitor_captures')
    .insert({
      domain: `modal-${mark.slice(0, 8)}.test`,
      brand_name: 'Modal competitor',
      status: 'live',
      subscription_status: 'subscribed',
      synthetic: false
    })
    .select('id')
    .single()
  expect(capture.error).toBeNull()
  const mailbox = await service
    .from('inbox_mailboxes')
    .upsert({ key: 'fake', transport: 'fake' }, { onConflict: 'key' })
    .select('id')
    .single()
  expect(mailbox.error).toBeNull()
  const emails = Array.from({ length: 6 }, (_, index) => ({
    id: randomUUID(),
    subject: `Modal fixture email ${index}`,
    received_at: new Date(Date.now() - index * 60_000).toISOString()
  }))
  for (const { error } of [
    await service.from('competitor_subscriptions').insert({
      tenant_id: tenant.id,
      capture_id: capture.data!.id,
      created_by: actor.id,
      label: 'Modal competitor'
    }),
    await service.from('inbox_messages').insert(
      emails.map((email, index) => ({
        ...email,
        mailbox_id: mailbox.data!.id,
        uidvalidity: Number.parseInt(mark.slice(0, 8), 16) + 1,
        uid: index + 1,
        message_key: createHash('sha256').update(email.id).digest('hex'),
        state: 'too_large',
        raw_bytes: 1,
        synthetic: false
      }))
    ),
    await service.from('competitor_emails').insert(
      emails.map((email) => ({
        capture_id: capture.data!.id,
        id: randomUUID(),
        inbox_message_id: email.id,
        external_id: email.id,
        received_at: email.received_at,
        subject: email.subject,
        text_content: email.subject,
        safe_html: `<p>${email.subject}</p>`,
        format_override: 'design',
        micro: {},
        synthetic: false
      }))
    )
  ])
    expect(error).toBeNull()
  const setupCalls: string[] = []
  const sessions = new Map<string, SetupRow & { request: string }>()
  const jobs = new Map<string, SetupRow>()
  await page.route('**/api/v1/campaign-setups', async (route) => {
    const request = route.request().postDataJSON()
    setupCalls.push(request.op)
    if (request.op === 'options')
      return route.fulfill({
        json: {
          options: {
            timezone: 'UTC',
            products: Array.from({ length: 8 }, (_, i) => ({
              id: `p${i}`,
              title: `Fixture balm ${i}`
            })),
            audiences: [
              { id: 'Engaged90', label: 'Engaged 90 days' },
              { id: 'NewSeg', label: 'Christmas buyers' }
            ],
            offers: [{ code: 'SORRY10', percent: 10 }]
          }
        }
      })
    if (request.op === 'recover')
      return route.fulfill({
        json: {
          setup:
            [...sessions.values()].find((s) => s.request === request.request) ??
            null
        }
      })
    if (request.op === 'save') {
      const previous = request.id
        ? sessions.get(request.id)
        : [...sessions.values()].find((s) => s.request === request.request)
      const row: SetupRow & { request: string } = {
        id: previous?.id ?? randomUUID(),
        revision: (previous?.revision ?? 0) + 1,
        state: 'draft',
        timezone: 'UTC',
        input: request.input,
        result: null,
        request: request.request,
        created_at: previous?.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
      sessions.set(row.id, row)
      return route.fulfill({ json: { setup: row } })
    }
    if (request.op === 'read')
      return route.fulfill({ json: { setup: sessions.get(request.id) } })
    if (request.op === 'preview')
      return route.fulfill({
        json: {
          preview: {
            timezone: 'UTC',
            products: [],
            audience: { id: 'Engaged90', label: 'Engaged 90 days' },
            offer: null,
            messages: [],
            warnings: []
          }
        }
      })
    if (request.op === 'build') {
      const row = sessions.get(request.id)!
      if (row.state !== 'submitted') {
        const job = randomUUID()
        row.state = 'submitted'
        row.result = {
          jobs: [{ kind: 'reference', index: 0, id: job }],
          plannedSms: 0
        }
        jobs.set(job, row)
      }
      return route.fulfill({ json: { setup: row, result: row.result } })
    }
    // GROS-ASK-003: the words are made up here, no AI.
    if (request.op === 'letter')
      return route.fulfill({
        json: {
          letter: {
            subject: request.change
              ? 'We are so sorry about your order'
              : 'Your order is running late',
            preheader: 'We are sorry, and here is when to expect it.',
            greeting: 'Hi there,',
            body: [
              'We are sorry. If you ordered from December 20, your order is taking longer than it should.',
              'It can take until January 15 to arrive. You do not need to do anything.',
              'To say sorry, here is a little off your next order.'
            ],
            signoff: 'Warmly,',
            signature: 'The Modal studio team',
            offer: { code: 'SORRY10', percent: 10 },
            links: []
          }
        }
      })
    return route.abort()
  })

  let generationComplete = false
  await page.route('**/api/v1/reference-campaigns', async (route) => {
    const request = route.request().postDataJSON()
    const row = jobs.get(request.input)
    if (!row) return route.fallback()
    return route.fulfill({
      json: {
        campaign: {
          id: request.input,
          revision: 1,
          state: generationComplete ? 'ready' : 'generating',
          progress: generationComplete
            ? 'Your design is ready'
            : 'Generating copy',
          error: null,
          timezone: row.timezone,
          title: row.input.title,
          journey: 'send',
          ready: generationComplete,
          edits: {
            subject: generationComplete ? 'Your winter balm routine' : '',
            preview: generationComplete ? 'Simple care for colder days' : '',
            links: [],
            date: row.input.date,
            time: row.input.time,
            audience: row.input.audience
          },
          reference: {
            id: row.input.reference,
            title: 'Selected fixture design',
            brand: 'Fixture studio',
            date: null,
            html: '<p>Fixture design</p>',
            image: null
          },
          image: null,
          html: generationComplete
            ? '<h1>Your winter balm routine</h1><p>Apply a thin layer before heading outdoors.</p>'
            : null,
          phone: null,
          audiences: [{ id: row.input.audience, label: 'Confirmed audience' }],
          sendAt: null,
          schedulingEnabled: false,
          klaviyoUrl: null,
          canRetryGeneration: false,
          canPullBack: false,
          sectionLocations: [],
          copyFields: [],
          notes: [],
          hasDesignEdits: false
        }
      }
    })
  })

  await page.goto('/plan')
  const dialog = page.locator('dialog[open]').last()
  const shelf = page.getByRole('region', { name: 'Launch a sequence' })
  const press = (name: string) =>
    dialog.getByRole('button', { name, exact: true }).click()
  const seesCard = async (name: string) => {
    for (const size of laptops) {
      await page.setViewportSize(size)
      await dialog
        .locator('.campaign-send-now')
        .evaluate((el) => el.scrollIntoView({ block: 'start' }))
      for (const button of [name, 'Send', 'Close campaign planner'])
        await inView(
          dialog.getByRole('button', { name: button, exact: true }).last(),
          `${button} at ${size.width}×${size.height}`
        )
    }
    await page.setViewportSize(laptops[0]!)
  }
  const shot = async (name: string) => {
    if (process.env.MODAL_SHOTS)
      await page.screenshot({ path: `${process.env.MODAL_SHOTS}/${name}.png` })
  }
  await shelf.getByRole('button', { name: 'Product drop', exact: true }).click()
  await seesButton(page, dialog, 'Next')
  await dialog.getByRole('button', { name: /^See all/ }).click()
  await seesButton(page, dialog, 'Next')
  for (const heading of [
    'How many messages?',
    'Tell GROS about it',
    'Steal a design'
  ]) {
    await dialog.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(dialog.getByRole('heading', { name: heading })).toBeVisible()
    if (heading === 'Tell GROS about it') {
      // CAMP-SEQ-CHAT-001: Next waits until GROS has every answer.
      await expect(
        dialog.getByRole('button', { name: 'Next', exact: true })
      ).toBeDisabled()
      await press('Fixture balm 1')
      await shot('sequence-info')
      for (const answer of [
        'Use this product',
        'Nothing special',
        'Engaged 90 days',
        'Use this date'
      ]) {
        await seesCard(answer)
        if (answer === 'Engaged 90 days') {
          // SEG-DESCRIBE-001: the sequence knows the segment he just made.
          const made = await mockSegments(page)
          await describeSegment(page, dialog)
          await expect(
            dialog.getByRole('definition').filter({ hasText: made.name })
          ).toBeVisible()
          continue
        }
        if (answer === 'Use this date') {
          // CAMP-SEQ-CHAT-002: GROS says it in the chat when it is too soon.
          const date = dialog.getByLabel('Date', { exact: true })
          await date.fill((await date.getAttribute('min'))!)
          await press(answer)
          await expect(dialog.getByText(/is too soon for/)).toBeVisible()
          await seesButton(page, dialog, 'Next')
          const change = dialog.getByRole('button', { name: /^Change to / })
          await inView(change, 'Change to a later date')
          await expect(
            dialog.getByRole('button', { name: /^Remove these / })
          ).toBeVisible()
          await change.click()
          await expect(change).toBeHidden()
          await expect(
            dialog.getByText(/Every message can go out/)
          ).toBeVisible()
          continue
        }
        await press(answer)
      }
    }
    await seesButton(page, dialog, 'Next')
  }
  await dialog.getByRole('button', { name: 'I’ll pick' }).click()
  await seesButton(page, dialog, 'Next')
  // CAMP-SEQ-PLAN-001: the finished plan opens again in the chat.
  await press('Change the plan')
  await seesButton(page, dialog, 'Done')
  await inView(
    dialog.getByRole('button', { name: 'Send', exact: true }),
    'The text bar of Change the plan'
  )
  await shot('sequence-change')
  await press('Remove a message')
  await dialog
    .getByRole('button', { name: /^Remove “/ })
    .last()
    .click()
  await expect(dialog.getByText(/Done, I removed “/)).toBeVisible()
  await expect(dialog.getByText(/· 1 removed/)).toBeVisible()
  await press('Done')
  await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  await seesButton(page, dialog, 'Set it up')
  await dialog.getByRole('button', { name: 'Set it up' }).click()
  await expect(
    dialog.getByLabel(/^Launch details|^Tell GROS what/)
  ).toBeVisible()
  await seesButton(page, dialog, 'Review')

  for (const [option, button] of [
    ['Plan my month', 'Plan my month'],
    ['Send an email', 'Send']
  ] as const) {
    await page.goto('/plan')
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await dialog.getByRole('button', { name: option, exact: true }).click()
    await expect(
      dialog.getByRole('button', { name: 'Close campaign planner' })
    ).toBeVisible()
    await seesButton(page, dialog, button)
    // CAMP-UX-018: the empty chat already has its full height.
    if (option === 'Send an email')
      expect((await dialog.boundingBox())!.height).toBeCloseTo(
        laptops[0]!.height - 48,
        0
      )
  }

  // CAMP-SEND-001: GROS asks in the chat and every choice is a card in it.
  setupCalls.length = 0
  // GROS-ASK-004: any email in his own words. GROS's answers are made up here.
  let answer: { text: string; ui: object } = {
    text: 'A winter sale, nice. A design works best, so they see the balms.',
    ui: {
      title: 'Winter sale',
      message: 'Lower prices all week.',
      format: 'design',
      design_words: ['winter sale', 'sale'],
      ask: [
        {
          about: 'products',
          question: 'Which balms go on sale?',
          options: []
        },
        {
          about: 'offer',
          question: 'Is there a code, or are the prices already lower?',
          options: []
        },
        {
          about: 'audience',
          question: 'Everyone, or your best customers first?',
          options: []
        },
        { about: 'date', question: 'Which day does it start?', options: [] }
      ]
    }
  }
  await page.route('**/api/v1/gros/turns/*', (route) =>
    route.fulfill({
      json: {
        id: 'turn',
        chat: 'chat',
        status: 'succeeded',
        progress: '',
        canResume: false,
        body: JSON.stringify({
          format: 'gros-answer-v1',
          source: '',
          blocks: [{ type: 'text', text: answer.text }],
          campaignUi: {
            type: 'email',
            products: [],
            offer: null,
            message: null,
            audience: null,
            date: null,
            time: null,
            ...answer.ui
          }
        })
      }
    })
  )
  const tell = async (words: string) => {
    await dialog.getByLabel('Message to GROS').fill(words)
    await press('Send')
  }
  await shot('chat-start')
  await tell('winter sale on our balms, lower prices all week')
  await expect(dialog.getByText('Which balms go on sale?')).toBeVisible()
  await press('Fixture balm 1')
  await seesCard('Use this product')
  await shot('chat-sale')
  await press('Use this product')
  await press('No discount')
  // SEG-DESCRIBE-001: a described segment answers who, right in the chat.
  const segments = await mockSegments(page)
  if (process.env.MODAL_SHOTS)
    await page.screenshot({ path: `${process.env.MODAL_SHOTS}/chat-who.png` })
  await describeSegment(page, dialog)
  // Done answers the question: nothing more to press.
  await expect(dialog.getByText(segments.name).first()).toBeAttached()
  if (process.env.MODAL_SHOTS)
    await page.screenshot({ path: `${process.env.MODAL_SHOTS}/chat-made.png` })
  await seesCard('Use this date')
  await press('Use this date')
  await expect(dialog.getByRole('article').first()).toBeAttached()
  await seesCard('Use this design')
  // Earlier answers remain editable until the design is chosen.
  await press('Change: Which balms go on sale?')
  await press('Fixture balm 2')
  await press('Use these products')
  await dialog.getByRole('article').first().getByRole('button').first().click()
  await press('Use this design')
  await expect(
    dialog.getByRole('status').filter({ hasText: /^Generating copy$/ })
  ).toBeVisible()
  const saved = [...sessions.values()].find((s) => s.state === 'submitted')!
  expect(saved.input.brief).toBe('Lower prices all week.')
  expect(saved.input.productIds).toEqual(['p1', 'p2'])
  expect(saved.input.offerCode).toBeNull()
  expect(saved.input.audience).toBe('NewSeg')
  const email = dialog.getByRole('region', { name: 'Your email' }).first()
  const talk = dialog.getByRole('region', { name: 'Chat with GROS' })
  const [left, right] = [
    (await email.boundingBox())!,
    (await talk.boundingBox())!
  ]
  expect(left.x + left.width).toBeLessThan(right.x)
  expect(right.width).toBe(390)
  await shot('chat-generating')
  const submissions = setupCalls.filter((op) => op === 'build').length
  await page.reload()
  await expect(
    dialog.getByRole('status').filter({ hasText: /^Generating copy$/ })
  ).toBeVisible()
  expect(setupCalls.filter((op) => op === 'build')).toHaveLength(submissions)
  await expect(dialog.getByRole('combobox', { name: 'Who' })).toHaveCount(0)
  generationComplete = true
  await page.reload()
  await expect(
    dialog
      .frameLocator('iframe[title="Your email HTML"]')
      .getByRole('heading', {
        name: 'Your winter balm routine'
      })
  ).toBeVisible()
  await expect(
    dialog.getByText('Preview text: Simple care for colder days')
  ).toBeVisible()
  await expect(dialog.getByText('Edit', { exact: true })).toBeVisible()
  await seesCard('Save draft')
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  expect(setupCalls.filter((op) => op === 'build')).toHaveLength(submissions)
  generationComplete = false

  // SEG-DESCRIBE-002: he names a group without a segment. GROS makes it by
  // itself and the chat goes on. GROS's answer is made up here.
  answer = {
    text: 'Got it: you want to say sorry to everyone who ordered from December 20 on, because their orders can take until January 15. Let me make a segment for them, and I’ll write it as a plain text email, that feels more personal than a design.',
    ui: {
      title: 'Sorry for late orders',
      message: 'We are sorry: your order is running late.',
      who: 'Ordered on or after December 20, 2026',
      format: 'text',
      ask: [
        {
          about: 'offer',
          question:
            'Do you want to give them a discount on their next order, to say sorry?',
          options: []
        }
      ]
    }
  }
  await page.goto('/plan')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await press('Send an email')
  await dialog
    .getByLabel('Message to GROS')
    .fill('an apology to those who bought from the 20th')
  await press('Send')
  await expect(dialog.getByText(/I made “Christmas buyers”/)).toBeVisible()
  await expect(
    dialog.getByText('Christmas buyers · 1,240 people')
  ).toBeAttached()
  await expect(
    dialog.getByText('Do you want to give them a discount', { exact: false })
  ).toBeVisible()
  if (process.env.MODAL_SHOTS)
    await page.screenshot({
      path: `${process.env.MODAL_SHOTS}/chat-went-on.png`
    })
  // GROS-ASK-003: no design to pick, the written email is there by itself.
  await press('10% off · SORRY10')
  const written = dialog.getByRole('article', { name: 'Your email' })
  await expect(written).toContainText('Your order is running late')
  await expect(dialog.getByText('Pick a design')).toHaveCount(0)
  await seesCard('Create this email')
  if (process.env.MODAL_SHOTS)
    await page.screenshot({
      path: `${process.env.MODAL_SHOTS}/chat-written.png`
    })
  expect(setupCalls).toContain('save')
  // GROS-ASK-006: closed and opened again is a new chat.
  await dialog.getByRole('button', { name: 'Close campaign planner' }).click()
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await press('Send an email')
  await expect(dialog.getByText('What do you want to send?')).toBeVisible()
  await expect(written).toHaveCount(0)
  await expect(
    dialog.getByText('an apology to those who bought from the 20th')
  ).toHaveCount(0)
  await shot('chat-reopened')

  // GROS-ASK-004: an email of no known kind, with questions only it needs.
  const openDay = 'We open our studio for visitors on Saturday, January 16.'
  const signUp = {
    about: 'detail',
    question: 'Do people need to sign up?',
    options: ['No, just come', 'Yes, there is a link']
  }
  answer = {
    text: 'Lovely, an open day on Saturday, January 16. I’ll write it as a short personal letter: an invitation feels warmer from a person than from a poster.',
    ui: {
      title: 'Open day at our studio',
      message: openDay,
      format: 'text',
      ask: [
        {
          about: 'detail',
          question: 'Where is it, and from what time to what time?',
          options: []
        },
        signUp
      ]
    }
  }
  await tell('we open our studio for visitors on jan 16')
  await expect(dialog.getByText('Where is it, and from')).toBeVisible()
  await shot('chat-open-day')
  answer = {
    text: 'Good, I’ll put the address and the hours near the top.',
    ui: {
      message: `${openDay} It is at 5 Mill Street, from 10:00 to 16:00.`,
      ask: [signUp]
    }
  }
  await tell('5 Mill Street, 10 to 4')
  await expect(
    dialog.getByRole('button', { name: 'No, just come' })
  ).toBeVisible()
  await shot('chat-open-day-next')
  answer = {
    text: 'Even better, then they can just walk in.',
    ui: {
      message: `${openDay} It is at 5 Mill Street, from 10:00 to 16:00. No need to sign up.`,
      ask: []
    }
  }
  await press('No, just come')
  await expect(dialog.getByText('Who gets it?')).toBeVisible()
  await shot('chat-open-day-who')

  // GROS-ASK-005: a designed email about no product, straight to the designs.
  await press('Start over')
  answer = {
    text: 'Nice, a weekend sale on the whole shop. I’ll make it a design: something this big should be seen at once.',
    ui: {
      title: '20% off this weekend',
      message:
        '20% off everything, from Saturday, January 2 to Sunday, January 3.',
      format: 'design',
      ask: []
    }
  }
  await tell('20% off everything this weekend, prices are already lower')
  await expect(dialog.getByText('Who gets it?')).toBeVisible()
  await shot('chat-no-product')
  await press('Engaged 90 days')
  await expect(dialog.getByRole('article').first()).toBeAttached()
  await expect(dialog.getByText(/which products/i)).toHaveCount(0)
  await shot('chat-no-product-designs')
  await dialog.getByRole('article').first().getByRole('button').first().click()
  await press('Use this design')
  await expect(
    dialog.getByRole('status').filter({ hasText: /^Generating copy$/ })
  ).toBeVisible()
  const noProduct = [...sessions.values()].find(
    (s) => s.input.title === '20% off this weekend' && s.state === 'submitted'
  )!
  expect(noProduct.input.productIds).toEqual([])
  expect(noProduct.input.brief).toMatch(/^20% off everything/)
  await shot('chat-no-product-generating')
  expect(setupCalls).toContain('build')

  await page.goto('/plan')
  await page
    .getByRole('region', { name: 'Find a campaign design' })
    .getByRole('button', { name: 'See all' })
    .click()
  await expect(dialog.getByRole('article').nth(5)).toBeAttached()
  await seesButton(page, dialog, 'Steal this email')
  await dialog.getByRole('article').first().getByRole('button').first().click()
  await dialog.getByRole('button', { name: 'Steal this email' }).click()
  await seesButton(page, dialog, 'Design it right now')
})

test('every popup screen shows its next step and what a tool opens', async ({
  page
}) => {
  test.slow()
  await newOwner(page, { prefix: 'modal-popup', name: 'Popup studio' })
  const close = page.getByRole('link', { name: 'Close', exact: true })
  const seen = async (next: Locator) => {
    for (const size of laptops) {
      await page.setViewportSize(size)
      await inView(next, `next step at ${size.width}×${size.height}`)
      await inView(close, `Close at ${size.width}×${size.height}`)
    }
  }
  await page.goto('/popups/new')
  const use = page.getByRole('button', { name: 'Use this popup' })
  await seen(use)
  await use.click()
  await expect(page).toHaveURL(/\/popups\/[0-9a-f-]{36}$/, { timeout: 20_000 })
  const popup = page.url()
  await seen(page.getByRole('button', { name: 'Go live' }))

  // A quick button opens its part, with the first choice and Go live in view.
  const tools = page.getByRole('group', { name: 'Popup chat tools' })
  const chat = page.getByRole('tab', { name: 'Chat', exact: true })
  for (const [tool, part] of [
    ['Change the offer', 'Offer'],
    ['Edit text', 'Words'],
    ['Brand style', 'Look']
  ] as const)
    for (const size of laptops) {
      await page.setViewportSize(size)
      await tools.getByRole('button', { name: tool, exact: true }).click()
      const where = `${tool} at ${size.width}×${size.height}`
      const tab = page.getByRole('tab', { name: new RegExp(`^${part}`) })
      await expect(tab, where).toHaveAttribute('aria-selected', 'true')
      await inView(tab, where)
      await expect(
        page
          .locator('#popup-part')
          .locator('input:visible, textarea:visible, button:visible')
          .first(),
        where
      ).toBeInViewport()
      await inView(page.getByRole('button', { name: 'Go live' }), where)
      await chat.click()
      await expect(tools).toBeVisible()
    }

  // A started conversation keeps the room: no quick buttons.
  await page.setViewportSize(laptops[0]!)
  await page.getByLabel('Describe a popup change').fill('Remove the teaser')
  await page.getByRole('button', { name: 'Send popup change' }).click()
  const talk = page.getByRole('log', { name: 'Popup design conversation' })
  await expect(talk.getByText(/Teaser removed from/)).toBeInViewport()
  await expect(tools).toHaveCount(0)
  expect((await talk.boundingBox())!.height).toBeGreaterThan(220)

  await page.goto(`${popup}/ready`)
  await seen(page.getByRole('button', { name: /go live$/i }))
})

test('the admin store window keeps Close and Save store in view', async ({
  page
}) => {
  await login(page, 'admin')
  await page.goto('/admin/clients')
  await page
    .getByRole('button', { name: /^Manage / })
    .first()
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Edit store', { exact: true }).click()
  for (const size of laptops) {
    await page.setViewportSize(size)
    for (const name of ['Save store', 'Close store controls'])
      await inView(
        dialog.getByRole('button', { name }),
        `${name} at ${size.width}×${size.height}`
      )
  }
})

test('a popup window opens over the Popups page, and closing goes back to it', async ({
  page
}) => {
  test.slow()
  await newOwner(page, { prefix: 'modal-behind', name: 'Popup page behind' })
  await page.setViewportSize(laptops[0]!)
  const behind = page.getByText('What popup are we building today?')
  const reachable = page.getByRole('heading', {
    name: 'What popup are we building today?'
  })
  const pick = page.getByRole('heading', { name: 'Pick a popup you like' })
  const back = async () => {
    await expect(page).toHaveURL(/\/popups$/)
    await expect(pick).toHaveCount(0)
    await expect(reachable).toBeVisible()
  }

  // From See all: the same page, where he left it, dimmed.
  await page.goto('/popups')
  const all = page.getByRole('link', { name: 'See all' })
  await all.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, 120))
  const place = await page.evaluate(() => window.scrollY)
  await all.click()
  await expect(pick).toBeVisible()
  await expect(behind).toBeVisible()
  await expect(reachable).toHaveCount(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(place)
  await page.getByRole('link', { name: 'Close', exact: true }).click()
  await back()
  expect(await page.evaluate(() => window.scrollY)).toBe(place)
  await all.click()
  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await back()
  await all.click()
  await expect(pick).toBeVisible()
  await page.goBack()
  await back()

  // Its own address and a reload show the page behind too.
  await page.goto('/popups/new')
  await expect(pick).toBeVisible()
  await expect(behind).toBeVisible()
  await page.reload()
  await expect(pick).toBeVisible()
  await expect(behind).toBeVisible()

  // So do the next windows; the new popup is on the page once closed.
  await page.getByRole('button', { name: 'Use this popup' }).click()
  await expect(page).toHaveURL(/\/popups\/[0-9a-f-]{36}$/, { timeout: 20_000 })
  await expect(page.getByLabel('Popup name')).toBeVisible()
  await expect(behind).toBeVisible()
  const popup = page.url()
  for (const next of ['ready', 'tests']) {
    await page.goto(`${popup}/${next}`)
    await expect(
      page.getByRole('link', { name: 'Close', exact: true })
    ).toBeVisible()
    await expect(behind).toBeVisible()
  }
  await page.goto(popup)
  await page.getByRole('link', { name: 'Close', exact: true }).click()
  await back()
  await expect(
    page.getByRole('table', { name: 'Your popups' }).getByRole('row')
  ).toHaveCount(2)
})
