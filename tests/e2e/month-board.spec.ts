import { createHash, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Locator } from '@playwright/test'
import { newOwner } from './new-owner'

const laptops = [
  { width: 1470, height: 775 },
  { width: 1280, height: 620 }
]
const month = `${new Date().getUTCFullYear() + 1}-02`
const planned = [
  ['02', 'How to wash linen', 'education', 'how to, guide'],
  ['05', 'Meet our weavers', 'story', 'meet, behind'],
  ['09', 'New linen sheets', 'sales', 'new'],
  ['13', 'Gift for Valentine’s Day', 'sales', 'gift'],
  ['17', 'Fold it like a hotel', 'education', 'tips'],
  ['20', 'Winter sale starts', 'sales', 'sale'],
  ['24', 'Last days of winter sale', 'sales', 'last day'],
  ['27', 'Why flax lasts', 'education', 'story']
] as const
const products = ['Linen sheets', 'Linen towels', 'Duvet cover'].map(
  (title, i) => ({ id: `p${i}`, title })
)
const colours = ['#d9e4d3', '#f1d9c9', '#d5dfea', '#efe3b8']

test('CAMP-MONTH-001 from set up to a design for every email of the month', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'month', name: 'Juniper Lane' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  // Ten made-up emails of a brand he follows: the designs to choose from.
  const mark = randomUUID()
  const capture = await service
    .from('competitor_captures')
    .insert({
      domain: `month-${mark.slice(0, 8)}.test`,
      brand_name: 'Month competitor',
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
  const emails = [
    'How to care for wool',
    'Behind the loom',
    'New in: cotton throws',
    'A gift they will keep',
    'Five tips for a calm bedroom',
    'The big sale is on',
    'Last day to save',
    'Our story',
    'Our best sellers',
    'Your guide to better sleep'
  ].map((subject, index) => ({
    id: randomUUID(),
    subject,
    received_at: new Date(Date.now() - index * 60_000).toISOString()
  }))
  for (const { error } of [
    await service.from('competitor_subscriptions').insert({
      tenant_id: tenant.id,
      capture_id: capture.data!.id,
      created_by: actor.id,
      label: 'Month competitor'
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
      emails.map((email, i) => ({
        capture_id: capture.data!.id,
        id: randomUUID(),
        inbox_message_id: email.id,
        external_id: email.id,
        received_at: email.received_at,
        subject: email.subject,
        text_content: email.subject,
        safe_html: `<table width="640" align="center" cellpadding="0" cellspacing="0" style="font-family:Georgia,serif;color:#25352a"><tr><td align="center" style="padding:28px;font-size:22px">Month competitor</td></tr><tr><td align="center" bgcolor="${colours[i % 4]}" style="padding:110px 40px;font-size:52px;line-height:1.1">${email.subject}</td></tr><tr><td align="center" style="padding:36px 60px;font-size:20px;line-height:1.5">Made to last, and better with every wash.</td></tr><tr><td align="center" style="padding-bottom:60px"><a style="background:#25352a;color:#fff;padding:18px 40px;font-size:20px">Shop now</a></td></tr>${[
          'Wool blanket',
          'Cotton throw',
          'Soft pillow'
        ]
          .map(
            (name, n) =>
              `<tr><td align="center" bgcolor="${colours[(i + n + 1) % 4]}" style="height:250px;font-size:34px">${name}</td></tr><tr><td align="center" style="padding:24px 60px 40px;font-size:20px">Woven slowly, made to keep for years.</td></tr>`
          )
          .join(
            ''
          )}<tr><td align="center" bgcolor="#25352a" style="padding:44px;color:#fff;font-size:18px">Month competitor</td></tr></table>`,
        format_override: 'design',
        micro: {},
        synthetic: false
      }))
    )
  ])
    expect(error).toBeNull()

  // The store and the build are made up here: no Klaviyo, Shopify or AI.
  type Setup = { id: string; input: { title: string }; state: string }
  const setups: Setup[] = []
  await page.route('**/api/v1/campaign-setups', async (route) => {
    const request = route.request().postDataJSON()
    const row = (setup: Setup) => ({
      ...setup,
      revision: 1,
      result: setup.state === 'submitted' ? { jobs: [], plannedSms: 0 } : null,
      updated_at: new Date().toISOString()
    })
    const answers: Record<string, () => unknown> = {
      options: () => ({
        options: {
          timezone: 'UTC',
          products,
          audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
          offers: [{ code: 'WINTER15', percent: 15 }]
        }
      }),
      winningIdeas: () => ({
        state: 'ready',
        ideas: [
          [
            'Valentine’s offer hunt',
            'Santa hid the code',
            'offer',
            'Readers look for the offer hidden in the email'
          ],
          [
            'Valentine’s gift guide',
            'Early Black Friday Gift Finder',
            'nothing',
            'Helps readers pick linen for the person they love'
          ],
          [
            'A gift for someone special',
            'POV you bought it for your mom',
            'nothing',
            'Shows the moment the gift is opened'
          ],
          [
            'Last hours reminder',
            'Cyber Monday Evening Reminder',
            'deadline',
            'One short reminder on the last day of the offer'
          ]
        ].map(([title, old, needs, how], index) => ({
          id: `w${index}`,
          from: {
            title: old,
            date: `${Number(month.slice(0, 4)) - 1}-${['12-10', '11-20', '12-05', '11-30'][index]}`,
            orders: 184 - 30 * index,
            revenue: 9120 - 1400 * index,
            revenuePerRecipient: 0.4,
            clickRate: 0.03,
            currency: 'USD'
          },
          element: 'Something to find',
          angle: 'Finding it feels like a game',
          layout: null,
          structure: null,
          cta: null,
          audience: null,
          needs,
          idea: {
            title,
            how,
            event: null,
            product: null,
            needs
          }
        }))
      }),
      monthOffer: () => ({
        offer: {
          label: '15% off all sheets, Feb 20 to 26',
          percent: 15,
          code: 'SHEETS15',
          firstDay: `${month}-20`,
          lastDay: `${month}-26`,
          state: 'works',
          note: 'Tested in Shopify: SHEETS15 gives 15% off.'
        }
      }),
      list: () => ({ setups: setups.map(row) }),
      save: () => {
        const setup = { id: randomUUID(), input: request.input, state: 'draft' }
        setups.push(setup)
        return { setup: row(setup) }
      },
      build: () => {
        const setup = setups.find((s) => s.id === request.id)!
        setup.state = 'submitted'
        return { setup: row(setup) }
      }
    }
    const answer = answers[request.op]
    return answer ? route.fulfill({ json: answer() }) : route.abort()
  })
  const shot = async (name: string) => {
    if (process.env.MODAL_SHOTS)
      await page.screenshot({ path: `${process.env.MODAL_SHOTS}/${name}.png` })
  }
  // EMAIL-TALL-001: where he picks an email it is three times as tall as wide,
  // and the email inside fits its card from side to side.
  const tall = async (previews: Locator) => {
    await expect(previews.first()).toBeVisible()
    for (const at of await previews.evaluateAll((all) =>
      all.map((card) => {
        const box = card.getBoundingClientRect()
        const email = card.querySelector('iframe')?.getBoundingClientRect()
        return {
          tall: box.height / box.width,
          fits: email ? email.width / box.width : 1
        }
      })
    )) {
      expect(at.tall).toBeCloseTo(3, 1)
      expect(at.fits).toBeCloseTo(1, 1)
    }
  }
  const inViewEverywhere = async (buttons: Locator[], name: string) => {
    for (const size of laptops) {
      await page.setViewportSize(size)
      for (const button of buttons)
        await expect(button).toBeInViewport({ ratio: 1 })
      await shot(`${name}-${size.width}`)
    }
    await page.setViewportSize(laptops[0]!)
  }

  // Set up: an offer in his own words, a key date, and nothing leaves the page.
  await page.goto(`/plan?month=${Number(month.slice(0, 4))}-01`)
  await page.getByRole('button', { name: 'Plan February', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /^Plan February/ })
  const close = dialog.getByRole('button', { name: 'Close campaign planner' })
  // WIN-IDEAS-001: a past winner is a new idea, never the old email again.
  await dialog
    .locator('label', { hasText: 'Valentine’s offer hunt' })
    .click({ timeout: 10_000 })
  await expect(
    dialog.getByRole('checkbox', { name: /^Valentine’s offer hunt/ })
  ).toBeChecked()
  await expect(dialog.getByText('Winning ideas to build on')).toBeVisible()
  await expect(dialog.getByText(/Needs an offer$/)).toBeVisible()
  await dialog
    .locator('label', { hasText: 'Last hours reminder' })
    .scrollIntoViewIfNeeded()
  await shot('winning-ideas')
  await expect(dialog.getByText(/Nothing sends/)).toHaveCount(0)
  await dialog
    .getByLabel('Add an offer')
    .fill('15% off all sheets in the last week')
  await dialog.getByLabel('Add an offer').press('Enter')
  await expect(dialog.getByText(/Tested in Shopify/)).toBeVisible()
  await inViewEverywhere(
    [dialog.getByRole('button', { name: 'Plan my month', exact: true }), close],
    'setup'
  )
  await dialog
    .getByRole('button', { name: 'Plan my month', exact: true })
    .click()
  await expect(page).toHaveURL(/chat=[0-9a-f-]+/)
  const chat = new URL(page.url()).searchParams.get('chat')!
  // GROS gets the new idea and what worked, never the name of the old email.
  const asked = await service
    .from('chat_messages')
    .select('body')
    .eq('conversation_id', chat)
    .eq('role', 'user')
  expect(asked.error).toBeNull()
  expect(asked.data![0]!.body).toContain('- Valentine’s offer hunt:')
  expect(asked.data![0]!.body).toContain('What worked: Something to find')
  expect(asked.data![0]!.body).not.toContain('Santa')
  // GROS's plan is written by the test: no live AI here.
  const written = await service
    .from('chat_messages')
    .update({
      body: JSON.stringify({
        format: 'gros-answer-v1',
        source: '',
        blocks: [
          {
            type: 'text',
            text: 'Your February: teach early, sell from the 9th, and end with the winter sale. Do the towels go in the sale too?'
          }
        ],
        proposed: true,
        campaignUi: {
          type: 'plan',
          title: 'February',
          campaigns: planned.map(([day, title, kind, words]) => ({
            date: `${month}-${day}`,
            title,
            channel: 'email_design',
            goal:
              kind === 'sales'
                ? 'Show the sheets and why they are worth it this week.'
                : 'Teach one useful thing they can do today.',
            reference: null,
            kind,
            products: kind === 'sales' ? ['Linen sheets'] : [],
            offer: title.includes('sale') ? 'WINTER15' : null,
            audience: 'Engaged 90 days',
            design_words: words.split(', ')
          }))
        }
      })
    })
    .eq('conversation_id', chat)
    .eq('role', 'assistant')
    .select('id')
  expect(written.error).toBeNull()
  expect(written.data).toHaveLength(1)
  await page.reload()

  // The list is big on the left, the chat is phone-size on the right.
  const plan = dialog.getByRole('region', { name: 'Your plan', exact: true })
  const box = dialog.getByRole('textbox', { name: /change/i })
  await expect(plan.getByText('How to wash linen')).toBeVisible()
  expect((await plan.boundingBox())!.width).toBeGreaterThan(700)
  expect((await box.boundingBox())!.width).toBeLessThan(400)
  await inViewEverywhere(
    [
      plan.getByRole('button', { name: 'Approve plan', exact: true }),
      box,
      close
    ],
    'plan'
  )
  await plan.getByRole('button', { name: 'Change Why flax lasts' }).click()
  await shot('change')
  await plan
    .getByRole('button', { name: 'Take out of the plan', exact: true })
    .click()
  await expect(plan.getByText('Why flax lasts')).toHaveCount(0)
  await expect(plan.getByText(/^7 emails/)).toBeVisible()
  await plan.getByRole('button', { name: 'Approve plan', exact: true }).click()

  // A design for every email, then the whole month is made in one go.
  const create = plan.getByRole('button', {
    name: 'Create 7 emails',
    exact: true
  })
  await expect(create).toBeEnabled({ timeout: 20_000 })
  await expect(plan.getByText('How to wash linen')).toBeInViewport()
  await inViewEverywhere([create, box, close], 'designs')
  const previews = page.locator('.campaign-preview:visible')
  await tall(previews)
  await plan
    .getByRole('button', { name: 'Change the design of How to wash linen' })
    .click()
  await tall(page.locator('.campaign-design-gallery .campaign-preview'))
  await inViewEverywhere(
    [plan.getByRole('button', { name: 'Use this design', exact: true })],
    'pick'
  )
  await plan.getByRole('button', { name: 'All emails' }).click()
  await create.click()
  await expect(plan.getByRole('heading', { name: /of 7 emails/ })).toBeVisible({
    timeout: 20_000
  })
  await shot('made')
  expect(setups.map((s) => s.input.title)).toEqual(
    planned.slice(0, 7).map(([, title]) => title)
  )
  await page.goto('/inspiration')
  await tall(page.getByRole('button', { name: /^View full email/ }))
  await page.mouse.wheel(0, 480)
  await page.waitForTimeout(500)
  await shot('competitors')
})
