import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { newOwner } from './new-owner'

// ABT-001: the A/B tests section. Klaviyo is never asked: the flow is not
// saved there, and the numbers of the finished test are written here.
test('ABT-001 the owner tests one offer against another in a flow', async ({
  page
}) => {
  test.setTimeout(120_000)
  const owner = await newOwner(page, {
    prefix: 'ab-tests',
    name: 'Test studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )

  // Nothing to test yet, and the way to a flow.
  await page.goto('/home')
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'A/B tests' })
    .click()
  await expect(
    page.getByRole('heading', { name: 'A/B tests', level: 1 })
  ).toBeVisible()
  await expect(page.getByText('No tests yet.')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Find the best test' })
  ).toBeVisible()

  // Two codes in Settings.
  await page.goto('/settings')
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Campaign rules' })
    .click()
  const max = page.getByRole('region', { name: 'Biggest discount' })
  await max.getByLabel('Percent off, 0 to 100').fill('20')
  await max.getByRole('button', { name: 'Save biggest discount' }).click()
  await expect(max.getByText(/^Saved/)).toBeVisible()
  const codes = page.getByRole('region', { name: 'Discount codes' })
  for (const [code, percent] of [
    ['BACK15', '15'],
    ['BACK10', '10']
  ] as const) {
    await codes.getByLabel('Code', { exact: true }).fill(code)
    await codes.getByLabel('Percent off', { exact: true }).fill(percent)
    await codes.getByRole('button', { name: 'Add code' }).click()
    await expect(
      codes.getByRole('button', { name: `Remove: ${code}` })
    ).toBeVisible()
  }

  // A Win back flow with every email ready.
  const made = await owner.rpc(
    'begin_journey_flow' as never,
    {
      t: tenant.id,
      request: randomUUID(),
      flow_kind: 'winback',
      steps: [
        { reference: randomUUID(), waitHours: 2160 },
        { reference: randomUUID(), waitHours: 2328 }
      ]
    } as never
  )
  expect(made.error).toBeNull()
  const flow = made.data as unknown as string
  const emails = await owner
    .from('journey_flow_messages' as never)
    .select('campaign_id')
    .eq('flow_id', flow)
    .order('position')
  const actor = (await owner.auth.getUser()).data.user!.id
  const ready = async (campaign: string, i: number) => {
    const lease = randomUUID()
    const job = { t: tenant.id, actor, job: campaign, p_lease: lease }
    const claimed = await service.rpc(
      'client_design_claim' as never,
      { ...job, p_playbook: { version: 'test', text: 'Fixture' } } as never
    )
    expect(claimed.error).toBeNull()
    const saved = await service.rpc(
      'client_design_submit' as never,
      {
        ...job,
        p_version: 1,
        p_digest: 'a'.repeat(64),
        p_design: {},
        p_qa: { passed: true, issues: [] },
        p_draft: {
          subject: i ? 'Last days for 15% off' : 'We saved you 15% off',
          preview: 'Use BACK15 at checkout',
          html: `<main style="font:18px Georgia;padding:48px 32px;text-align:center;background:#f4efe6"><h1 style="font-size:40px;margin:0 0 16px">Come back for 15% off</h1><p>Your next order is waiting. Use code <b>BACK15</b> at checkout.</p><a style="display:block;margin:32px 0;padding:18px;background:#20352b;color:#fff;text-decoration:none" href="https://store.example/discount/BACK15">Shop now</a></main>`,
          links: []
        },
        p_phone: `${tenant.id}/${campaign}/phone.jpg`
      } as never
    )
    expect(saved.error).toBeNull()
  }
  for (const [i, e] of (
    emails.data as unknown as { campaign_id: string }[]
  ).entries())
    await ready(e.campaign_id, i)

  // ABT-002: the kept ideas, best first, and how each one starts. The AI is
  // not connected here, so they are written as GROS keeps them.
  const idea = {
    v: 2,
    source: 'flow',
    id: 'FlwCart',
    place: 'Left a cart',
    lever: 'timing',
    goal: 'orders',
    a: 'First email after 24 hours',
    b: 'First email after 8 hours',
    why: '4,812 people left a cart and 96 ordered, and the first email waits a whole day. If an earlier one sells more, every cart after that earns more.',
    facts: ['Last 90 days: 4,812 people, 96 orders, $6,240'],
    weeks: 6,
    sample: false,
    code: null,
    offer: null
  }
  const kept = await service.rpc(
    'save_ab_test_ideas' as never,
    {
      t: tenant.id,
      actor,
      new_ideas: [
        idea,
        {
          ...idea,
          source: 'draft',
          id: flow,
          place: 'Win back',
          lever: 'offer',
          a: '15% off (BACK15)',
          b: '10% off (BACK10)',
          why: 'This flow is new and has no numbers yet. You learn if the smaller discount brings back as many people and keeps more of every sale.',
          facts: ['Not live yet, so it has no numbers'],
          weeks: null,
          code: 'BACK10'
        },
        {
          ...idea,
          source: 'email',
          id: '',
          place: 'your next campaign',
          lever: 'letter',
          a: 'A designed email',
          b: 'A short plain letter from a person, without pictures',
          why: 'Your emails without an offer already earn $0.31 per person. You learn if a simple letter sells as well, which is much faster to make.',
          facts: [
            'Your campaigns: usually 9,400 people, 212 clicks, 58 orders',
            'With an offer: $0.34 per person. Without: $0.31'
          ],
          weeks: null
        },
        // Not offered any more: a popup that is gone, and a code that ended.
        {
          ...idea,
          source: 'popup',
          id: randomUUID(),
          place: 'Old popup',
          lever: 'offer',
          offer: 'free-shipping'
        },
        {
          ...idea,
          id: 'FlwOld',
          lever: 'offer',
          b: '30% off (OLD30) in the last email',
          code: 'OLD30'
        }
      ]
    } as never
  )
  expect(kept.error).toBeNull()
  await page.goto('/tests')
  const ideas = page.getByRole('heading', { level: 3 })
  await expect(ideas).toHaveText([
    'Timing in Left a cart',
    'Offer in Win back',
    'Design or letter in your next campaign'
  ])
  await expect(
    page.getByRole('link', { name: /^Open in Klaviyo: Timing/ })
  ).toHaveAttribute('href', 'https://www.klaviyo.com/flow/FlwCart/edit')
  await expect(
    page.getByRole('button', { name: /^Make this test/ })
  ).toBeVisible()
  await page.getByText('How to set it up in Klaviyo').first().click()
  await expect(
    page.getByText('In Path #1, choose Random sample and set it to 50%.')
  ).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)

  // From the flow to its test.
  await page.goto(`/journey/built/${flow}`)
  await page.getByRole('link', { name: 'A/B test', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/tests/new\\?flow=${flow}$`))
  await expect(page.getByText('15% off (BACK15)')).toBeVisible()
  await expect(page.getByLabel('10% off (BACK10)')).toBeChecked()
  // The other kind of test asks for its own words.
  await page.getByLabel('Subject of the first email').check()
  await expect(
    page.getByLabel('Version B subject', { exact: true })
  ).toBeVisible()
  await page.getByLabel('Offer', { exact: true }).check()
  await page.getByRole('button', { name: 'Make the test' }).click()

  await expect(
    page.getByRole('heading', { name: 'Offer in Win back', level: 1 })
  ).toBeVisible()
  await expect(
    page.getByText('Starts when the flow is saved in Klaviyo and turned on.')
  ).toBeVisible()
  const a = page.getByRole('region', { name: 'Version A' })
  const b = page.getByRole('region', { name: 'Version B' })
  await expect(
    a.frameLocator('iframe').getByText('Come back for 15% off')
  ).toBeVisible()
  await expect(
    b.frameLocator('iframe').getByText('Come back for 10% off')
  ).toBeVisible()
  await expect(b.getByText('We saved you 10% off')).toBeVisible()
  await expect(b.getByText('Use BACK10 at checkout')).toBeVisible()
  // No number and no winner before it runs.
  await expect(page.getByText('Winner')).toHaveCount(0)
  await expect(page.getByText('People', { exact: true })).toHaveCount(0)

  await page.goto('/tests')
  await expect(
    page
      .getByRole('region', { name: 'Not started' })
      .getByRole('link', { name: /Offer.*Win back/ })
  ).toBeVisible()
  const id = (
    (
      await owner
        .from('flow_ab_tests' as never)
        .select('id')
        .single()
    ).data as unknown as { id: string }
  ).id

  // The finished test, as GROS records it once the flow ran in Klaviyo.
  const claimed = await owner.rpc(
    'claim_journey_flow_save' as never,
    { t: tenant.id, flow } as never
  )
  expect(claimed.error).toBeNull()
  const { token } = claimed.data as unknown as { token: string }
  await page.goto(`/tests/${id}`)
  await expect(page.getByRole('button', { name: 'Remove test' })).toHaveCount(0)
  const saved = await service.rpc(
    'finish_journey_flow_save' as never,
    {
      t: tenant.id,
      flow,
      token,
      outcome: 'saved',
      klaviyo_flow: 'FakeFlow1'
    } as never
  )
  expect(saved.error).toBeNull()
  const counts = {
    a: { people: 1204, goals: 61, sales: 4270 },
    b: { people: 1188, goals: 104, sales: 7488 }
  }
  for (const [name, args] of [
    [
      'count_flow_ab_test',
      { started: new Date().toISOString(), test_counts: counts }
    ],
    [
      'end_flow_ab_test',
      {
        test_outcome: 'b',
        why: 'Version B got 73% more orders per person.',
        test_counts: counts
      }
    ]
  ] as const) {
    const done = await service.rpc(
      name as never,
      { t: tenant.id, test: id, ...args } as never
    )
    expect(done.error).toBeNull()
  }
  await page.goto('/tests')
  await expect(
    page
      .getByRole('region', { name: 'Finished' })
      .getByText('Version B got 73% more orders per person.')
  ).toBeVisible()
  await page.getByRole('link', { name: /Offer.*Win back/ }).click()
  await expect(b.getByText('Winner')).toBeVisible()
  await expect(a.getByText('Winner')).toHaveCount(0)
  await expect(b.getByText('104 (8.8%)')).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ).toBe(false)
})
