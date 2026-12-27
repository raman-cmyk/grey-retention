import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  db: vi.fn(),
  service: vi.fn(),
  journey: vi.fn(),
  looks: vi.fn(),
  live: vi.fn(),
  save: vi.fn(),
  redirect: vi.fn((to: string): never => {
    throw new Error(`redirect:${to}`)
  })
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.db }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: mocks.service
}))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/admin-email-catalog/references', () => ({
  readCatalogLooks: mocks.looks
}))
vi.mock('@/features/popups/lists', () => ({ liveKlaviyoClient: mocks.live }))
vi.mock('./save', async (original) => ({
  ...(await original<typeof import('./save')>()),
  saveFlowToKlaviyo: mocks.save
}))
vi.mock('./read', async (original) => ({
  ...(await original<typeof import('./read')>()),
  journeyView: mocks.journey
}))

import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import { buildFlow, deleteBuiltFlow, saveBuiltFlow } from './actions'
import { builtFlow, builtFlows, builtPreview, builtStore } from './built'
import { BuiltFlowScreen, builtLine, nextEmail } from './built-screen'
import { JourneyScreen } from './journey-screen'
import { readJourney } from './read'
import { pickLooks } from './recipes'

const now = new Date('2026-12-27T12:00:00Z')
const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
  transport: recordedFlowsTransport(() => now),
  maxWaits: 0
})
const tenant = '00000000-0000-4000-8000-000000000101'
const flowId = '00000000-0000-4000-8000-000000000901'
const jobs = [
  '00000000-0000-4000-8000-000000000911',
  '00000000-0000-4000-8000-000000000912'
]
const request = '00000000-0000-4000-8000-000000000921'
const email = `<p>You left <span data-gros-cart="name">Bench mat</span>.</p><a data-gros-cart="link" href="https://store.example/products/bench-mat">Back to your cart</a>`
const row = (first: object = {}, second: object = {}) => ({
  id: flowId,
  kind: 'cart',
  state: 'designing',
  created_at: now.toISOString(),
  mine: true,
  messages: [first, second].map((over, i) => ({
    position: i + 1,
    wait_hours: i ? 24 : 1,
    job: jobs[i],
    status: 'queued',
    working: false,
    revision: 1,
    problem: null,
    subject: null,
    preview: null,
    html: null,
    ...over
  }))
})
/** A database that answers the three flow commands and records them. */
function db(
  flows: object[] = [],
  made: object = { data: flowId, error: null }
) {
  const rpc = vi.fn(async (name: string) =>
    name === 'journey_flows_built'
      ? { data: flows, error: null }
      : name === 'begin_journey_flow'
        ? made
        : { data: null, error: null }
  )
  return { rpc }
}
const owner = {
  kind: 'client',
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: tenant,
  tenantRole: 'owner'
}
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(fields)) data.set(k, v)
  return data
}
const done = {
  status: 'awaiting_approval',
  subject: 'Still thinking it over?',
  preview: 'Your cart is saved',
  html: email
}

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] })
  vi.stubEnv('JOURNEY_BUILD', 'on')
  vi.stubEnv('AUTH_MODE', 'supabase')
  mocks.context.mockResolvedValue(owner)
  mocks.service.mockReturnValue({})
  mocks.looks.mockResolvedValue([
    {
      id: 'look-a',
      emailType: 'abandoned_cart',
      role: 'first_touch',
      quality: 4
    },
    { id: 'look-b', emailType: 'abandoned_cart', role: 'follow_up', quality: 3 }
  ])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('choosing the designs a flow is laid out from', () => {
  const look = (id: string, emailType: string, role: string, quality = 3) => ({
    id,
    emailType,
    role,
    quality
  })
  it('takes a cart email for each place in the sequence', () => {
    expect(
      pickLooks('cart', [
        look('browse', 'browse_abandonment', 'first_touch', 5),
        look('second', 'abandoned_cart', 'follow_up'),
        look('first', 'abandoned_cart', 'first_touch'),
        look('plain', 'abandoned_cart', 'unknown', 5)
      ])
    ).toEqual(['first', 'second'])
  })
  it('gives two emails different designs, the better first', () => {
    expect(
      pickLooks('cart', [
        look('ok', 'abandoned_cart', 'unknown', 2),
        look('good', 'abandoned_cart', 'unknown', 5)
      ])
    ).toEqual(['good', 'ok'])
  })
  it('uses the one design twice rather than none, and says when there is none', () => {
    expect(
      pickLooks('cart', [look('only', 'abandoned_checkout', 'single')])
    ).toEqual(['only', 'only'])
    expect(pickLooks('cart', [])).toBeNull()
  })
})

describe('reading the flows GROS is building', () => {
  it('says where each email stands', async () => {
    const flows = await builtFlows(
      db([
        row(done, { status: 'claimed', working: true }),
        {
          ...row(
            { status: 'needs_you', problem: 'No product photo' },
            { status: 'qa_failed' }
          ),
          id: jobs[0]
        }
      ]) as never,
      tenant
    )
    expect(flows.map((f) => f.emails.map((e) => e.state))).toEqual([
      ['ready', 'designing'],
      ['look', 'stopped']
    ])
    expect(flows[0]).toMatchObject({ name: 'Left a cart', ready: 1 })
    expect(flows[0]!.emails[1]!.title).toBe('Common doubts')
  })
  it('shows nothing rather than a broken page when the read fails or is not ours', async () => {
    const broken = {
      rpc: async () => ({ data: null, error: { code: '42501' } })
    }
    expect(await builtFlows(broken as never, tenant)).toEqual([])
    expect(await builtFlow(broken as never, tenant, flowId)).toBeNull()
    expect(
      await builtFlow(db([row()]) as never, tenant, 'not-an-id')
    ).toBeNull()
  })
  it('reads the store’s site whichever way it was saved', async () => {
    const saved = (domain: string | null) =>
      builtStore(
        {
          from: () => ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { domain, brand_name: 'Store' },
                  error: null
                })
              })
            })
          })
        } as never,
        tenant
      )
    for (const domain of [
      'store.example',
      'https://store.example',
      'http://store.example/',
      ' Store.example/pages/about '
    ])
      expect(await saved(domain), domain).toEqual({
        name: 'Store',
        site: 'https://store.example'
      })
    expect((await saved(null)).site).toBeNull()
    expect((await saved('not a site')).site).toBeNull()
  })
  it('previews the email with the sample product, and without product details', () => {
    const store = { name: 'Store', site: 'https://store.example' }
    expect(builtPreview(email, 'sample', store)).toContain('Bench mat')
    const plain = builtPreview(email, 'plain', store)
    expect(plain).toContain('your item')
    expect(plain).not.toContain('Bench mat')
    expect(plain).not.toContain('bench-mat')
  })
})

describe('the Build button', () => {
  const screenWith = async (
    building?: Parameters<typeof JourneyScreen>[0]['building']
  ) => {
    const journey = await readJourney(client, now)
    render(<JourneyScreen journey={journey} stage="left" building={building} />)
  }
  it('is offered to the owner on a place GROS can build', async () => {
    await screenWith({ flows: [], request })
    const build = screen.getAllByRole('button', { name: /^Build/ })
    expect(build).toHaveLength(1)
    expect(build[0]).toHaveAccessibleName('Build: Left a cart')
  })
  it('is not there for staff, or when Build is off', async () => {
    await screenWith({ flows: [], request: null })
    expect(screen.queryByRole('button', { name: /^Build/ })).toBeNull()
  })
  it('gives way to the flow being built', async () => {
    const [flow] = await builtFlows(db([row(done)]) as never, tenant)
    await screenWith({ flows: [flow!], request })
    expect(screen.queryByRole('button', { name: /^Build/ })).toBeNull()
    expect(
      screen.getByText('GROS is building this: 1 of 2 emails ready')
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      `/journey/built/${flowId}`
    )
  })
})

describe('a flow being built', () => {
  const show = async (messages: object[], props: object = {}) => {
    const flow = (await builtFlow(
      db([row(...(messages as [object?, object?]))]) as never,
      tenant,
      flowId
    ))!
    render(
      <BuiltFlowScreen
        flow={flow}
        asked={undefined}
        version={undefined}
        owner
        store={{ name: 'Store', site: 'https://store.example' }}
        {...props}
      />
    )
    return flow
  }
  it('continues with the unfinished email only', async () => {
    const flow = await show([done])
    expect(nextEmail(flow)?.position).toBe(2)
    const go = screen.getByRole('link', { name: 'Continue in Claude' })
    expect(decodeURIComponent(go.getAttribute('href')!)).toContain(jobs[1])
    expect(decodeURIComponent(go.getAttribute('href')!)).not.toContain(jobs[0])
    const steps = within(screen.getByRole('list', { name: 'Sequence' }))
    expect(
      steps.getByRole('link', {
        name: 'Email, 1 hour: Still thinking it over?, Ready'
      })
    ).toBeVisible()
    expect(
      steps.getByRole('link', {
        name: 'Email, Day 1: Common doubts, Waiting for your Claude'
      })
    ).toHaveAttribute('aria-current', 'true')
    expect(
      screen.getByText('Stops when they start checkout or place an order')
    ).toBeVisible()
  })
  it('starts in Claude before anything is designed', async () => {
    await show([])
    expect(screen.getByRole('link', { name: 'Open in Claude' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
  })
  it('shows a finished email both ways, and says it is not in Klaviyo', async () => {
    await show([done, { ...done, subject: 'Questions before you order?' }], {
      asked: '1',
      version: 'plain'
    })
    expect(
      screen.getByText(/saved in GROS only, not in Klaviyo yet/)
    ).toBeVisible()
    expect(screen.queryByRole('link', { name: /in Claude/ })).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Without product details' })
    ).toHaveAttribute('aria-current', 'true')
    expect(
      screen.getByTitle('Still thinking it over?').getAttribute('srcdoc')
    ).toContain('your item')
  })
  it('says why Claude stopped, and lets staff only look', async () => {
    await show([{ status: 'needs_you', problem: 'No product photo' }], {
      owner: false
    })
    expect(screen.getByText('No product photo')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(screen.queryByRole('link', { name: /in Claude/ })).toBeNull()
  })
})

describe('the Build click', () => {
  const ready = async (over: object = {}) => ({
    state: 'ready',
    sample: false,
    journey: { ...(await readJourney(client, now)), ...over }
  })
  const click = (fields = { kind: 'cart', request }) =>
    buildFlow({}, form(fields))
  it('makes the flow with one design per email, then opens it', async () => {
    const store = db()
    mocks.db.mockResolvedValue(store)
    mocks.journey.mockResolvedValue(await ready())
    await expect(click()).rejects.toThrow(`redirect:/journey/built/${flowId}`)
    expect(store.rpc).toHaveBeenCalledWith('begin_journey_flow', {
      t: tenant,
      request,
      flow_kind: 'cart',
      steps: [
        { reference: 'look-a', waitHours: 1 },
        { reference: 'look-b', waitHours: 24 }
      ]
    })
    expect(mocks.looks).toHaveBeenCalledWith({}, tenant, [
      'abandoned_cart',
      'abandoned_checkout',
      'browse_abandonment'
    ])
  })
  it('opens the flow that is already being built, without making another', async () => {
    const store = db([row()])
    mocks.db.mockResolvedValue(store)
    await expect(click()).rejects.toThrow(`redirect:/journey/built/${flowId}`)
    expect(store.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.journey).not.toHaveBeenCalled()
  })
  it('refuses, in plain words, whatever the page showed', async () => {
    const store = db()
    mocks.db.mockResolvedValue(store)
    const refusal = async () => (await click()).error
    vi.stubEnv('JOURNEY_BUILD', '')
    expect(await refusal()).toBe('Building flows is not turned on yet.')
    vi.stubEnv('JOURNEY_BUILD', 'on')
    mocks.context.mockResolvedValueOnce({ ...owner, tenantRole: 'staff' })
    expect(await refusal()).toBe('Only the workspace owner can do this.')
    expect((await click({ kind: 'welcome', request })).error).toBe(
      'Reload the page and try again.'
    )
    mocks.journey.mockResolvedValueOnce({ ...(await ready()), sample: true })
    expect(await refusal()).toMatch(/sample store/)
    mocks.journey.mockResolvedValueOnce(await ready({ complete: false }))
    expect(await refusal()).toMatch(/not read all of your flows/)
    const journey = await readJourney(client, now)
    const taken = journey.stages.map((s) => ({
      ...s,
      slots: s.slots.map((slot) =>
        slot.key === 'cart'
          ? {
              ...slot,
              flows: [{ id: 'F', name: 'Cart', status: 'live', channels: [] }]
            }
          : slot
      )
    }))
    mocks.journey.mockResolvedValueOnce(await ready({ stages: taken }))
    expect(await refusal()).toBe('You already have this flow in Klaviyo.')
    const silent = journey.stages.map((s) => ({
      ...s,
      slots: s.slots.map((slot) =>
        slot.key === 'cart' ? { ...slot, state: 'missing' } : slot
      )
    }))
    mocks.journey.mockResolvedValueOnce(await ready({ stages: silent }))
    expect(await refusal()).toMatch(/does not send this signal/)
    mocks.journey.mockResolvedValue(await ready())
    mocks.looks.mockResolvedValueOnce([])
    expect(await refusal()).toMatch(/no designs for this flow/)
    mocks.looks.mockRejectedValueOnce(new Error('The library is offline.'))
    expect(await refusal()).toBe('GROS could not read its designs. Try again.')
    mocks.db.mockResolvedValue(db([], { data: null, error: { code: '23514' } }))
    expect(await refusal()).toBe('Wait a minute before building another flow.')
    expect(store.rpc).not.toHaveBeenCalledWith(
      'begin_journey_flow',
      expect.anything()
    )
    expect(mocks.redirect).not.toHaveBeenCalled()
  })
  it('lets only the owner delete', async () => {
    const store = db()
    mocks.db.mockResolvedValue(store)
    mocks.context.mockResolvedValueOnce({ ...owner, tenantRole: 'staff' })
    expect((await deleteBuiltFlow({}, form({ flow: flowId }))).error).toBe(
      'Only the workspace owner can do this.'
    )
    expect(store.rpc).not.toHaveBeenCalled()
    await expect(deleteBuiltFlow({}, form({ flow: flowId }))).rejects.toThrow(
      'redirect:/journey'
    )
    expect(store.rpc).toHaveBeenCalledWith('cancel_journey_flow', {
      t: tenant,
      flow: flowId
    })
  })
})

describe('saving a built flow in Klaviyo (FLOW-103)', () => {
  const both = [done, { ...done, subject: 'Questions before you order?' }]
  const saved = (save: object | null, messages: object[] = both) => ({
    ...row(...(messages as [object?, object?])),
    save
  })
  const show = async (flowRow: object, props: object = {}) => {
    const flow = (await builtFlow(db([flowRow]) as never, tenant, flowId))!
    render(
      <BuiltFlowScreen
        flow={flow}
        asked={undefined}
        version={undefined}
        owner
        canSave
        store={{ name: 'Store', site: 'https://store.example' }}
        {...props}
      />
    )
    return flow
  }
  const save = () => screen.queryByRole('button', { name: /sav/i })

  it('is offered to the owner once every email is ready', async () => {
    await show(saved(null))
    expect(save()).toHaveAccessibleName('Save in Klaviyo as a draft')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
  })
  it.each([
    ['an email is still open', saved(null, [done]), {}],
    ['the owner’s switch is off', saved(null), { canSave: false }],
    ['a member of staff looks', saved(null), { owner: false }]
  ])('is not offered while %s', async (_why, flowRow, props) => {
    await show(flowRow, props)
    expect(save()).toBeNull()
  })
  it('shows a saved flow as a draft in Klaviyo, with nothing left to save or delete', async () => {
    await show(saved({ state: 'saved', flow: 'FlwNew1', note: '' }))
    expect(
      screen.getByText(
        'Saved in Klaviyo. GROS made it as a draft and does not turn it on.'
      )
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Open in Klaviyo' })
    ).toHaveAttribute('href', 'https://www.klaviyo.com/flow/FlwNew1/edit')
    expect(save()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })
  it('says why a save did not finish and lets the owner go on', async () => {
    // Klaviyo was asked for the flow and did not answer: it may be there.
    await show(
      saved({
        state: 'paused',
        flow: null,
        note: 'Klaviyo is busy.',
        held: true
      })
    )
    expect(screen.getByText('Klaviyo is busy.')).toBeVisible()
    expect(save()).toHaveAccessibleName('Finish saving in Klaviyo')
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    cleanup()
    // Paused before anything was asked for: nothing is in Klaviyo.
    await show(
      saved({
        state: 'paused',
        flow: null,
        note: 'GROS could not read all of your store’s events.',
        held: false
      })
    )
    expect(save()).toHaveAccessibleName('Finish saving in Klaviyo')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
    cleanup()
    await show(
      saved({
        state: 'failed',
        flow: null,
        note: 'Klaviyo refused this flow.',
        held: false
      })
    )
    expect(screen.getByText('Klaviyo refused this flow.')).toBeVisible()
    expect(save()).toHaveAccessibleName('Try saving again')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
    cleanup()
    await show(saved({ state: 'saving', flow: null, note: '', held: true }))
    expect(
      screen.getByText(/GROS is saving this flow in Klaviyo/)
    ).toBeVisible()
    expect(save()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })
  it('shows the saved flow once on the journey, as the one GROS built', async () => {
    const journey = await readJourney(client, now)
    const [flow] = await builtFlows(
      db([saved({ state: 'saved', flow: 'FlwNew1', note: '' })]) as never,
      tenant
    )
    const slot = journey.stages
      .flatMap((s) => s.slots)
      .find((s) => s.key === 'cart')!
    slot.flows.push({
      id: 'FlwNew1',
      name: 'GROS · Left a cart (00000000)',
      status: 'draft',
      channels: ['email', 'email']
    })
    render(
      <JourneyScreen
        journey={journey}
        stage="left"
        building={{ flows: [flow!], request }}
      />
    )
    expect(
      screen.getByText(
        'GROS built this: 2 emails, saved in Klaviyo as a draft. Not turned on'
      )
    ).toBeVisible()
    expect(
      screen.queryByText(/Yours in Klaviyo: “GROS · Left a cart/)
    ).toBeNull()
    expect(screen.queryByRole('button', { name: /^Build/ })).toBeNull()
  })
  it('says what Klaviyo says about a saved flow: live, manual or gone', () => {
    const flow = {
      emails: [{}, {}],
      ready: 2,
      save: { state: 'saved', klaviyoFlow: 'FlwNew1', note: '', held: true }
    } as never
    expect(builtLine(flow, { status: 'live' })).toBe(
      'GROS built this: 2 emails. Live in Klaviyo'
    )
    expect(builtLine(flow, { status: 'manual' })).toContain('manual')
    expect(builtLine(flow, null)).toContain('does not see it there right now')
    expect(builtLine(flow)).toContain('as a draft')
  })

  describe('the Save click', () => {
    beforeEach(() => {
      vi.stubEnv('JOURNEY_SAVE', 'on')
      mocks.live.mockResolvedValue({ client: {} })
      mocks.save.mockResolvedValue({
        state: 'saved',
        flowId: 'FlwNew1',
        note: ''
      })
    })
    const click = () => saveBuiltFlow({}, form({ flow: flowId }))
    const brandRow: Record<string, unknown> = {
      select: () => brandRow,
      eq: () => brandRow,
      maybeSingle: async () => ({
        data: { domain: 'store.example', brand_name: 'Store' }
      })
    }
    const store = (flowRow: object = saved(null)) => {
      const made = db([flowRow])
      mocks.db.mockResolvedValue({ ...made, from: () => brandRow })
      return made
    }

    it('saves the whole flow for the owner and says it is a draft', async () => {
      store()
      expect(await click()).toEqual({
        message:
          'Saved in Klaviyo as a draft. Nothing is sent until you turn it on.'
      })
      const input = mocks.save.mock.calls[0]![0]
      expect(input.flow).toMatchObject({ id: flowId, ready: 2 })
      expect(input.flow.emails[0].html).toBe(email)
      expect(input.store.site).toBe('https://store.example')
    })
    it.each([
      [
        'the switch is off',
        () => vi.stubEnv('JOURNEY_SAVE', ''),
        'Saving flows in Klaviyo is not turned on yet.'
      ],
      [
        'staff click',
        () =>
          mocks.context.mockResolvedValueOnce({
            ...owner,
            tenantRole: 'staff'
          }),
        'Only the workspace owner can do this.'
      ],
      [
        'the demo is open',
        () => vi.stubEnv('AUTH_MODE', 'demo'),
        'Please sign in again.'
      ],
      [
        'the store is a sample',
        () =>
          mocks.live.mockResolvedValue({
            error: 'Klaviyo is not connected live.'
          }),
        'Connect your own Klaviyo account to save a flow there.'
      ],
      [
        'nothing could be started',
        () =>
          mocks.save.mockResolvedValue({
            state: 'refused',
            note: 'Not every email is ready yet.'
          }),
        'Not every email is ready yet.'
      ],
      [
        'Klaviyo refused',
        () =>
          mocks.save.mockResolvedValue({
            state: 'failed',
            note: 'Klaviyo refused this flow.'
          }),
        'Not saved in Klaviyo yet. The reason is beside the flow’s name.'
      ]
    ])('answers in plain words when %s', async (_why, arrange, words) => {
      store()
      arrange()
      expect((await click()).error).toBe(words)
    })
    it('asks Klaviyo nothing for a flow that is saved or not there', async () => {
      store(saved({ state: 'saved', flow: 'FlwNew1', note: '' }))
      expect((await click()).message).toContain('already saved')
      mocks.db.mockResolvedValue({ ...db([]), from: () => brandRow })
      expect((await saveBuiltFlow({}, form({ flow: flowId }))).error).toBe(
        'Reload the page and try again.'
      )
      expect(mocks.live).not.toHaveBeenCalled()
      expect(mocks.save).not.toHaveBeenCalled()
    })
    it('says so when another click is already saving', async () => {
      store()
      mocks.save.mockResolvedValue({ state: 'busy' })
      expect((await click()).message).toContain('already saving')
    })
  })
})
