import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  library: vi.fn(),
  context: vi.fn(),
  db: vi.fn(),
  service: vi.fn(),
  journey: vi.fn(),
  looks: vi.fn(),
  open: vi.fn(),
  pack: vi.fn(),
  live: vi.fn(),
  save: vi.fn(),
  turn: vi.fn(),
  flowNow: vi.fn(),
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
vi.mock('next/navigation', () => ({
  redirect: mocks.redirect,
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/admin-email-catalog/references', () => ({
  readCatalogLooks: mocks.looks,
  catalogOpen: mocks.open
}))
vi.mock('./template-library-read', () => ({
  readTemplateLibrary: mocks.library
}))
vi.mock('./pack-store', () => ({ chosenPack: mocks.pack }))
vi.mock('@/features/popups/lists', () => ({ liveKlaviyoClient: mocks.live }))
vi.mock('./save', async (original) => ({
  ...(await original<typeof import('./save')>()),
  saveFlowToKlaviyo: mocks.save
}))
vi.mock('./sending', async (original) => ({
  ...(await original<typeof import('./sending')>()),
  setFlowSending: mocks.turn,
  readFlowNow: mocks.flowNow
}))
vi.mock('./read', async (original) => ({
  ...(await original<typeof import('./read')>()),
  journeyView: mocks.journey
}))

import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import {
  buildFlow,
  deleteBuiltFlow,
  removeGoneFlow,
  saveBuiltFlow,
  setSmartSending,
  turnBuiltFlow
} from './actions'
import {
  builtFlow,
  builtFlows,
  builtPreview,
  builtStore,
  journeyBuildOn,
  messageName,
  reportedProblems
} from './built'
import { BuiltFlowScreen, builtLine, nextEmail, savedNow } from './built-screen'
import { FlowSendingCard } from './sending-card'
import { goTo, showFlows } from './testing'
import { readJourney } from './read'
import { pickLooks } from './recipes'
import { originalCards, templateLibrary } from './template-library'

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
  mocks.library.mockResolvedValue(templateLibrary())
  mocks.open.mockResolvedValue(true)
  mocks.pack.mockResolvedValue({ pack: null, designs: null, failed: false })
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
            { status: 'claimed' }
          ),
          id: jobs[0]
        },
        // Claude may be gone while its hour still runs (FLOW-120).
        row(done, { status: 'qa_failed', working: true })
      ]) as never,
      tenant
    )
    expect(flows.map((f) => f.emails.map((e) => e.state))).toEqual([
      ['ready', 'designing'],
      ['look', 'stopped'],
      ['ready', 'look']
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
  it('is on unless it is switched off', () => {
    expect(journeyBuildOn({} as never)).toBe(true)
    expect(journeyBuildOn({ JOURNEY_BUILD: 'off' } as never)).toBe(false)
  })
  it('gives way to the flow being built', async () => {
    goTo('?show=draft')
    const journey = await readJourney(client, now)
    const [flow] = await builtFlows(db([row(done)]) as never, tenant)
    showFlows(journey, { built: [flow!] })
    expect(
      screen.queryByRole('button', { name: 'Build it: Left a cart' })
    ).toBeNull()
    expect(
      screen.getByText('GROS is building this: 1 of 2 emails ready')
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'See flow Left a cart' })
    ).toHaveAttribute('href', `/journey/built/${flowId}`)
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
        changes={[]}
        request={'00000000-0000-4000-8000-0000000000aa'}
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
    expect(
      screen.getByText('Only for people who agreed to marketing emails')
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
  it.each(['qa_failed', 'needs_you'])(
    'never shows the notes for Claude of a %s draft (FLOW-NOTES-001)',
    async (status) => {
      const flow = await show([{ ...done, status, problem: 'Use font-family' }])
      expect(flow.emails[0]!.problem).toBe('Use font-family')
      expect(screen.queryByText(/font-family/)).toBeNull()
      expect(screen.getByText('Not finished yet')).toBeVisible()
      expect(screen.queryByText('Needs your look')).toBeNull()
      expect(
        screen.getByRole('link', { name: 'Continue in Claude' })
      ).toBeVisible()
    }
  )
  it('reads only what Claude asks the owner to decide on', async () => {
    const flow = (await builtFlow(
      db([row({ ...done, status: 'needs_you' }, done)]) as never,
      tenant,
      flowId
    ))!
    const query = {
      select: () => query,
      eq: vi.fn(() => query),
      in: vi.fn(async () => ({
        data: [{ id: jobs[0], problem: 'No product photo' }]
      }))
    }
    const service = { from: () => query } as never
    expect(await reportedProblems(service, tenant, flow)).toEqual({
      [jobs[0]!]: 'No product photo'
    })
    expect(query.eq).toHaveBeenCalledWith('tenant_id', tenant)
    expect(query.in).toHaveBeenCalledWith('id', [jobs[0]])
    expect(await reportedProblems(null, tenant, flow)).toEqual({})
    query.in.mockRejectedValue(new Error('down'))
    expect(await reportedProblems(service, tenant, flow)).toEqual({})
  })
  it('says why Claude stopped, and lets staff only look', async () => {
    await show([{ status: 'needs_you', problem: 'No product photo Fix it' }], {
      owner: false,
      reported: { [jobs[0]!]: 'No product photo' }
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
  describe('from an admin’s template (FLOW-TEMPLATES-001)', () => {
    const own = 'own-6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
    const card = structuredClone(originalCards.get('cart')!)
    card.messages[0]!.waitHours = 3
    const library = (over: object = {}) =>
      templateLibrary([{ key: own, revision: 2, card: { ...card, ...over } }])
    const start = (fields = {}) =>
      buildFlow(
        {},
        form({ kind: 'cart', request, template: own, revision: '2', ...fields })
      )
    it('makes the flow the admin wrote', async () => {
      const store = db()
      mocks.db.mockResolvedValue(store)
      mocks.journey.mockResolvedValue(await ready())
      mocks.library.mockResolvedValue(library())
      await expect(start()).rejects.toThrow('redirect:')
      expect(store.rpc).toHaveBeenCalledWith('begin_journey_flow', {
        t: tenant,
        request,
        flow_kind: 'cart',
        template: own,
        template_revision: 2,
        steps: [
          {
            reference: 'look-a',
            waitHours: 3,
            waitMinutes: 0,
            channel: 'email'
          },
          {
            reference: 'look-b',
            waitHours: 24,
            waitMinutes: 0,
            channel: 'email'
          }
        ]
      })
    })
    it('builds nothing the owner did not see', async () => {
      const store = db()
      mocks.db.mockResolvedValue(store)
      mocks.journey.mockResolvedValue(await ready())
      const changed = /was just changed/
      mocks.library.mockResolvedValue(library())
      expect((await start({ revision: '1' })).error).toMatch(changed)
      expect((await start({ kind: 'browse' })).error).toMatch(changed)
      expect((await start({ texts: 'on' })).error).toMatch(changed)
      expect((await start({ template: 'cart', revision: '1' })).error).toMatch(
        changed
      )
      mocks.library.mockResolvedValue(library({ hidden: true }))
      expect((await start()).error).toMatch(changed)
      mocks.library.mockRejectedValue(new Error('down'))
      expect((await start()).error).toMatch(/could not read this template/)
      expect(store.rpc).not.toHaveBeenCalledWith(
        'begin_journey_flow',
        expect.anything()
      )
    })
    it('builds no original that was hidden meanwhile', async () => {
      const store = db()
      mocks.db.mockResolvedValue(store)
      mocks.journey.mockResolvedValue(await ready())
      mocks.library.mockResolvedValue(
        templateLibrary([
          { key: 'cart', revision: 1, card: { ...card, hidden: true } }
        ])
      )
      expect((await click()).error).toMatch(/was just changed/)
      // Without the library GROS's own recipe still works.
      mocks.library.mockRejectedValue(new Error('down'))
      await expect(click()).rejects.toThrow('redirect:')
    })
    it('names its messages as the admin did', async () => {
      const [flow] = await builtFlows(
        db([{ ...row(), template: own, titles: ['One', 'Two'] }]) as never,
        tenant
      )
      expect(flow).toMatchObject({
        template: own,
        emails: [{ title: 'One' }, { title: 'Two' }]
      })
    })
  })
  describe('with texts (FLOW-115)', () => {
    /** What Klaviyo says about text messaging; null: nothing is set up. */
    const sms = (status: string | null) =>
      mocks.live.mockResolvedValue({
        client: {
          get: async (path: string) => {
            if (path.startsWith('/api/accounts'))
              return { data: [{ id: 'Acc1' }] }
            if (!status) throw new Error('not found')
            return {
              data: {
                id: 'Acc1',
                attributes: {
                  status,
                  org_prefix: 'Store',
                  opt_out_language: 'x'
                }
              }
            }
          }
        }
      })
    /** The database with its settings; `old`: it does not know texts yet. */
    const withSettings = (old = false) => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data: null,
          error: old ? { code: '42703' } : null
        })
      }
      return { ...db(), from: () => q }
    }
    const texts = (kind = 'cart') =>
      buildFlow({}, form({ kind, request, texts: 'on' }))
    it('says which messages are texts, and when', async () => {
      const store = withSettings()
      mocks.db.mockResolvedValue(store)
      mocks.journey.mockResolvedValue(await ready())
      mocks.live.mockResolvedValue({ error: 'Klaviyo is not connected live.' })
      await expect(texts()).rejects.toThrow('redirect:')
      expect(store.rpc).toHaveBeenCalledWith(
        'begin_journey_flow',
        expect.objectContaining({
          steps: [
            {
              reference: 'look-a',
              waitHours: 1,
              waitMinutes: 0,
              channel: 'email'
            },
            {
              reference: 'look-a',
              waitHours: 4,
              waitMinutes: 0,
              channel: 'text'
            },
            {
              reference: 'look-b',
              waitHours: 24,
              waitMinutes: 0,
              channel: 'email'
            }
          ]
        })
      )
    })
    it('starts nothing when Klaviyo cannot send texts, or it cannot be read', async () => {
      const store = withSettings()
      mocks.db.mockResolvedValue(store)
      mocks.journey.mockResolvedValue(await ready())
      sms('disabled')
      expect((await texts()).error).toMatch(/not set up to send texts yet/)
      sms(null)
      expect((await texts()).error).toMatch(/could not see in Klaviyo/)
      // A kind without texts never gets here from a real page.
      expect((await texts('browse')).error).toBe(
        'Reload the page and try again.'
      )
      expect(store.rpc).not.toHaveBeenCalledWith(
        'begin_journey_flow',
        expect.anything()
      )
    })
    it('makes nothing while the database would turn a text into an email', async () => {
      const store = withSettings(true)
      mocks.db.mockResolvedValue(store)
      mocks.journey.mockResolvedValue(await ready())
      expect((await texts()).error).toContain('Try again in a minute')
      expect(store.rpc).not.toHaveBeenCalledWith(
        'begin_journey_flow',
        expect.anything()
      )
    })
  })
  it('lays the flow out from the store’s own design pack (PACK-001)', async () => {
    const store = db([])
    mocks.db.mockResolvedValue(store)
    mocks.journey.mockResolvedValue(await ready())
    const email = (id: string, emailType: string) => ({
      id,
      emailType,
      role: 'single',
      quality: 3
    })
    mocks.pack.mockResolvedValue({
      pack: null,
      designs: {
        emails: [email('sale', 'sale'), email('cart', 'abandoned_cart')]
      },
      failed: false
    })
    await expect(click({ kind: 'cart', request })).rejects.toThrow('redirect:')
    expect(mocks.looks).not.toHaveBeenCalled()
    expect(store.rpc).toHaveBeenCalledWith(
      'begin_journey_flow',
      expect.objectContaining({
        steps: [
          { reference: 'cart', waitHours: 1 },
          { reference: 'sale', waitHours: 24 }
        ]
      })
    )
    // Without a real brand every design job would fail later.
    store.rpc.mockClear()
    mocks.open.mockResolvedValue(false)
    expect((await click({ kind: 'cart', request })).error).toMatch(
      /does not know your brand yet/
    )
    expect(store.rpc).not.toHaveBeenCalledWith(
      'begin_journey_flow',
      expect.anything()
    )
    mocks.open.mockResolvedValue(true)
    // Never another look than the one the owner chose.
    mocks.pack.mockResolvedValue({ pack: null, designs: null, failed: true })
    expect((await click({ kind: 'cart', request })).error).toMatch(
      /could not read your design pack/
    )
    mocks.pack.mockResolvedValue({
      pack: null,
      designs: { emails: [] },
      failed: false
    })
    expect((await click({ kind: 'cart', request })).error).toMatch(
      /has no emails right now/
    )
  })
  it('makes a flow of another kind beside the one there is (FLOW-108)', async () => {
    const store = db([row()])
    mocks.db.mockResolvedValue(store)
    mocks.journey.mockResolvedValue(await ready())
    await expect(click({ kind: 'browse', request })).rejects.toThrow(
      `redirect:/journey/built/${flowId}`
    )
    expect(store.rpc).toHaveBeenCalledWith(
      'begin_journey_flow',
      expect.objectContaining({
        flow_kind: 'browse',
        steps: [
          { reference: expect.any(String), waitHours: 2 },
          { reference: expect.any(String), waitHours: 48 }
        ]
      })
    )
    // The sample store already has a checkout flow of its own.
    expect((await click({ kind: 'checkout', request }))?.error).toBe(
      'You already have this flow in Klaviyo.'
    )
    expect((await click({ kind: 'welcome', request }))?.error).toBeTruthy()
  })
  it('builds no reminder that would not stop for people who buy (FLOW-110)', async () => {
    const store = db()
    mocks.db.mockResolvedValue(store)
    const view = await ready()
    mocks.journey.mockResolvedValue({
      ...view,
      journey: {
        ...view.journey,
        signals: [{ key: 'order', state: 'missing', last: null }]
      }
    })
    expect((await click()).error).toContain('does not send orders to Klaviyo')
    expect(store.rpc).not.toHaveBeenCalledWith(
      'begin_journey_flow',
      expect.anything()
    )
  })
  it('builds nothing beside a flow that starts the same way (FLOW-112)', async () => {
    const store = db()
    mocks.db.mockResolvedValue(store)
    const view = await ready()
    const slot = view.journey.stages
      .flatMap((s) => s.slots)
      .find((s) => s.key === 'order')!
    slot.beside = [{ ...slot.flows[0]!, name: 'Come again' }]
    slot.flows = []
    mocks.journey.mockResolvedValue(view)
    expect((await click({ kind: 'order', request })).error).toBe(
      'Your flow “Come again” starts the same way, so some people would get both.'
    )
    expect(store.rpc).not.toHaveBeenCalledWith(
      'begin_journey_flow',
      expect.anything()
    )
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
    vi.stubEnv('JOURNEY_BUILD', 'off')
    expect(await refusal()).toBe('Building flows is not turned on yet.')
    vi.stubEnv('JOURNEY_BUILD', 'on')
    mocks.context.mockResolvedValueOnce({ ...owner, tenantRole: 'staff' })
    expect(await refusal()).toBe('Only the workspace owner can do this.')
    expect((await click({ kind: 'other', request })).error).toBe(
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
        changes={[]}
        request={'00000000-0000-4000-8000-0000000000aa'}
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
  it('says how the flow gets into Klaviyo while no button does (FLOW-126)', async () => {
    const draft = saved({ state: 'saved', flow: 'FlwNew1', note: '' })
    const klaviyo = { status: 'draft', archived: false }
    const says = (words: RegExp) => screen.queryByText(words)
    await show(saved(null, [done]))
    expect(
      says(
        /^When all 2 emails are ready, a button here saves the flow in Klaviyo/
      )
    ).toBeVisible()
    cleanup()
    await show(saved(null, [done]), { canSave: false })
    expect(says(/not switched on in GROS yet\. You can finish/)).toBeVisible()
    cleanup()
    await show(saved(null), { canSave: false })
    expect(says(/not switched on in GROS yet\.$/)).toBeVisible()
    cleanup()
    await show(draft, { klaviyo })
    expect(says(/turn it on there/)).toBeVisible()
    cleanup()
    // The button says it, or there is nothing this person can do.
    await show(saved(null))
    expect(says(/a button here|switched on/)).toBeNull()
    cleanup()
    await show(draft, { klaviyo, canTurnOn: true })
    expect(says(/turn it on there/)).toBeNull()
    cleanup()
    await show(saved(null, [done]), { owner: false })
    expect(says(/a button here|switched on/)).toBeNull()
  })
  describe('for a flow that starts from a list (FLOW-109)', () => {
    const welcome = { ...saved(null), kind: 'welcome' }
    const lists = [
      { id: 'LstNews', name: 'Newsletter' },
      { id: 'LstVip', name: 'VIP' }
    ]
    const field = () =>
      document.querySelector<HTMLInputElement>('[name="list"]')

    it('asks which list, with the popup’s list chosen already', async () => {
      await show(welcome, { lists: { lists, preferred: 'LstVip' } })
      expect(save()).toBeVisible()
      expect(screen.getByText('Starts when someone joins')).toBeVisible()
      expect(field()!.value).toBe('LstVip')
    })
    it('chooses nothing for the owner when GROS cannot know', async () => {
      await show(welcome, { lists: { lists, preferred: null } })
      expect(field()!.value).toBe('')
      expect(screen.getAllByText('Choose a list')[0]).toBeVisible()
    })
    it.each([
      ['there is no list', { lists: [], preferred: null }, /Make a list/],
      [
        'the lists cannot be read',
        { lists: [], preferred: null, error: 'Klaviyo did not answer.' },
        'Klaviyo did not answer.'
      ]
    ])('says what is needed instead when %s', async (_why, given, words) => {
      await show(welcome, { lists: given })
      expect(save()).toBeNull()
      expect(screen.getByText(words)).toBeVisible()
    })
    it('asks for no list when an event starts the flow', async () => {
      await show(saved(null))
      expect(field()).toBeNull()
    })
  })
  it('shows a saved flow as a draft in Klaviyo, with nothing left to save or delete', async () => {
    await show(saved({ state: 'saved', flow: 'FlwNew1', note: '' }), {
      klaviyo: { status: 'draft', archived: false }
    })
    expect(
      screen.getByText(
        'Saved in Klaviyo as a draft. It sends nothing until it is turned on.'
      )
    ).toBeVisible()
    // Turn on is the owner's own switch (FLOW-104), off by default.
    expect(screen.queryByRole('button', { name: /^Turn/ })).toBeNull()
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
    goTo('?show=draft')
    showFlows(journey, { built: [flow!] })
    expect(
      screen.getByText(
        'GROS built this: 2 emails, saved in Klaviyo as a draft. Not turned on'
      )
    ).toBeVisible()
    expect(screen.queryByText(/^GROS · Left a cart/)).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Left a cart, draft' })
    ).toBeVisible()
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
    expect(builtLine(flow, { status: 'draft' })).toContain('Not turned on')
  })
  it('never says "not turned on" in the list when Klaviyo could not be read', () => {
    const line = (save: object) =>
      builtLine({
        emails: [{}, {}],
        ready: 2,
        save: {
          state: 'saved',
          klaviyoFlow: 'FlwNew1',
          note: '',
          held: true,
          sending: null,
          asked: null,
          ...save
        }
      } as never)
    for (const save of [
      {},
      { sending: 'live' },
      { sending: 'off' },
      { sending: 'off', asked: 'live' }
    ])
      expect(line(save)).not.toMatch(/Not turned on|Live in/)
    expect(line({})).toContain('cannot check it')
    expect(line({ sending: 'live' })).toContain('On when GROS last checked')
    expect(line({ sending: 'off' })).toContain('Off when GROS last checked')
    // Asked and never confirmed wins over the older record.
    expect(line({ sending: 'off', asked: 'live' })).toContain(
      'asked Klaviyo to turn it on'
    )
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
      expect(input.list).toBeNull()
    })
    it('passes on the list the owner chose, and nothing that is not one', async () => {
      store()
      await saveBuiltFlow({}, form({ flow: flowId, list: 'LstVip' }))
      expect(mocks.save.mock.calls[0]![0].list).toBe('LstVip')
      await saveBuiltFlow({}, form({ flow: flowId, list: '' }))
      expect(mocks.save.mock.calls[1]![0].list).toBeNull()
      expect(
        (await saveBuiltFlow({}, form({ flow: flowId, list: '../flows' })))
          .error
      ).toBeTruthy()
      expect(mocks.save).toHaveBeenCalledTimes(2)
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

describe('turning a saved flow on and off (FLOW-104)', () => {
  const both = [done, { ...done, subject: 'Questions before you order?' }]
  const savedRow = (save: object = {}) => ({
    ...row(...(both as [object?, object?])),
    save: { state: 'saved', flow: 'FlwNew1', note: '', held: true, ...save }
  })
  const show = async (
    save: object,
    props: object = {},
    flowRow: object = savedRow(save)
  ) => {
    const flow = (await builtFlow(db([flowRow]) as never, tenant, flowId))!
    render(
      <BuiltFlowScreen
        changes={[]}
        request={'00000000-0000-4000-8000-0000000000aa'}
        flow={flow}
        asked={undefined}
        version={undefined}
        owner
        canSave
        canTurnOn
        store={{ name: 'Store', site: 'https://store.example' }}
        {...props}
      />
    )
    return flow
  }
  const button = (name: string | RegExp) =>
    screen.queryByRole('button', { name })
  const header = () => screen.getByRole('region', { name: 'Flow' })

  it('offers Turn on for a draft and shows it as off', async () => {
    await show({}, { klaviyo: { status: 'draft', archived: false } })
    expect(button('Turn on')).toBeVisible()
    expect(button('Turn off')).toBeNull()
    expect(within(header()).getByText('Off')).toBeVisible()
    expect(button('Delete')).toBeNull()
  })

  it('shows a flow that is on as Live, with Turn off', async () => {
    await show({}, { klaviyo: { status: 'live', archived: false } })
    expect(within(header()).getByText('Live')).toBeVisible()
    expect(
      screen.getByText('On in Klaviyo. It sends when someone adds to cart.')
    ).toBeVisible()
    expect(button('Turn off')).toBeVisible()
    expect(button('Turn on')).toBeNull()
  })

  it('says how long it takes before a late flow writes (FLOW-111)', async () => {
    const late = {
      ...savedRow(),
      kind: 'winback',
      messages: savedRow().messages.map((m, i) => ({
        ...m,
        wait_hours: [90, 97][i]! * 24
      }))
    }
    const soon = /It can take that long before anyone gets one/
    await show({}, { klaviyo: { status: 'draft', archived: false } }, late)
    expect(screen.getByText(soon)).toBeVisible()
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(button('Turn on')!)
    expect(asked).toHaveBeenCalledWith(
      expect.stringContaining('90 days after someone places an order')
    )
    asked.mockRestore()
    cleanup()
    await show({}, { klaviyo: { status: 'live', archived: false } }, late)
    expect(
      screen.getByText(/^On in Klaviyo. Its first email goes out 90 days after/)
    ).toBeVisible()
    expect(screen.queryByText(soon)).toBeNull()
  })

  it('goes by what Klaviyo says now, not by what GROS last recorded', async () => {
    // Turned off in Klaviyo since GROS turned it on.
    await show(
      { sending: 'live' },
      { klaviyo: { status: 'draft', archived: false } }
    )
    expect(button('Turn on')).toBeVisible()
    expect(within(header()).queryByText('Live')).toBeNull()
  })

  it('lets a flow set to manual in Klaviyo be turned off', async () => {
    await show({}, { klaviyo: { status: 'manual', archived: false } })
    expect(within(header()).getByText('Manual')).toBeVisible()
    expect(button('Turn off')).toBeVisible()
  })

  it('says so when Klaviyo cannot be asked, and falls back on its last answer', async () => {
    await show({ sending: 'live' }, { klaviyo: null })
    expect(
      screen.getByText(
        'GROS cannot check Klaviyo right now. When it last checked, this flow was on.'
      )
    ).toBeVisible()
    // Never shown as Live on a guess.
    expect(within(header()).queryByText('Live')).toBeNull()
    expect(button('Turn off')).toBeVisible()
    cleanup()
    await show({}, { klaviyo: null })
    expect(button('Turn on')).toBeVisible()
    cleanup()
    // Asked and never confirmed: maybe on, so the way out is Turn off.
    await show({ sending: 'off', asked: 'live' }, { klaviyo: null })
    expect(screen.getByText(/has not confirmed it/)).toBeVisible()
    expect(screen.queryByText(/was off/)).toBeNull()
    expect(button('Turn off')).toBeVisible()
    expect(button('Turn on')).toBeNull()
  })

  it('offers only to remove a flow Klaviyo no longer has', async () => {
    await show({}, { klaviyo: 'gone' })
    expect(
      screen.getByText(
        'GROS cannot find this flow in the Klaviyo account that is connected now. It may have been deleted there.'
      )
    ).toBeVisible()
    expect(button('Remove from GROS')).toBeVisible()
    expect(button(/^Turn/)).toBeNull()
    expect(screen.queryByRole('link', { name: 'Open in Klaviyo' })).toBeNull()
    cleanup()
    // Recorded as gone, and Klaviyo cannot be asked now.
    await show({ sending: 'gone', held: false }, { klaviyo: null })
    expect(button('Remove from GROS')).toBeVisible()
    expect(button('Delete')).toBeNull()
  })

  it('offers nothing for an archived flow', async () => {
    await show({}, { klaviyo: { status: 'live', archived: true } })
    expect(screen.getByText(/Archived in Klaviyo/)).toBeVisible()
    expect(button(/^Turn/)).toBeNull()
  })

  it.each([
    ['staff', { owner: false }],
    ['an owner whose switch is off', { canTurnOn: false }]
  ])('shows the status to %s without the buttons', async (_who, props) => {
    await show({}, { klaviyo: { status: 'live', archived: false }, ...props })
    expect(within(header()).getByText('Live')).toBeVisible()
    expect(button(/^Turn/)).toBeNull()
  })

  it('reads where a saved flow stands', () => {
    const flow = { save: { state: 'saved' } } as never
    expect(savedNow({ save: null } as never, 'gone')).toBeNull()
    expect(savedNow({ save: { state: 'paused' } } as never)).toBeNull()
    expect(savedNow(flow)).toBe('unknown')
    expect(savedNow(flow, { status: 'draft', archived: false })).toBe('off')
    // A status GROS does not know is never shown as off.
    expect(savedNow(flow, { status: 'other', archived: false })).toBe('unknown')
    expect(savedNow(flow, { status: 'live', archived: true })).toBe('archived')
  })

  describe('the Turn on and Turn off clicks', () => {
    beforeEach(() => {
      vi.stubEnv('JOURNEY_TURN_ON', 'on')
      mocks.live.mockResolvedValue({ client: {} })
      mocks.db.mockResolvedValue(db([savedRow()]))
      mocks.turn.mockResolvedValue({ state: 'live', changed: true })
    })
    const click = (want = 'live') =>
      turnBuiltFlow({}, form({ flow: flowId, want }))

    it('turns on the flow GROS recorded, never an id from the page', async () => {
      expect(
        await turnBuiltFlow(
          {},
          form({ flow: flowId, want: 'live', klaviyoFlow: 'FlwTheirs' })
        )
      ).toEqual({ message: 'This flow is on. Klaviyo confirmed it.' })
      const input = mocks.turn.mock.calls[0]![0]
      expect(input.want).toBe('live')
      expect(input.flow.save).toMatchObject({
        state: 'saved',
        klaviyoFlow: 'FlwNew1'
      })
    })
    it('says what happened in plain words', async () => {
      mocks.turn.mockResolvedValue({ state: 'off', changed: true })
      expect((await click('off')).message).toBe(
        'This flow is off. Klaviyo confirmed it.'
      )
      mocks.turn.mockResolvedValue({ state: 'live', changed: false })
      expect((await click()).message).toContain('already on')
      mocks.turn.mockResolvedValue({ state: 'gone' })
      expect((await click()).error).toContain('cannot find this flow')
      mocks.turn.mockResolvedValue({ state: 'unsure', note: 'Not confirmed.' })
      expect((await click()).error).toBe('Not confirmed.')
      mocks.turn.mockResolvedValue({ state: 'refused', note: 'Another flow.' })
      expect((await click()).error).toBe('Another flow.')
    })
    it.each([
      [
        'the switch is off',
        () => vi.stubEnv('JOURNEY_TURN_ON', ''),
        'Turning flows on from GROS is not switched on yet.'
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
        'the flow is not there',
        () => mocks.db.mockResolvedValue(db([])),
        'Reload the page and try again.'
      ],
      [
        'the store is a sample',
        () =>
          mocks.live.mockResolvedValue({
            error: 'Klaviyo is not connected live.'
          }),
        'Connect your own Klaviyo account first.'
      ]
    ])('changes nothing when %s', async (_why, arrange, words) => {
      arrange()
      expect((await click()).error).toBe(words)
      expect(mocks.turn).not.toHaveBeenCalled()
    })
    it('refuses anything but on or off', async () => {
      expect((await click('manual')).error).toBe(
        'Reload the page and try again.'
      )
      expect(mocks.turn).not.toHaveBeenCalled()
    })
  })

  describe('removing a flow Klaviyo no longer has', () => {
    const click = () => removeGoneFlow({}, form({ flow: flowId }))
    const stores = () => {
      const mine = db([savedRow()])
      const service = { rpc: vi.fn(async () => ({ data: true, error: null })) }
      mocks.db.mockResolvedValue(mine)
      mocks.service.mockReturnValue(service)
      mocks.live.mockResolvedValue({ client: {} })
      return { mine, service }
    }

    it('asks Klaviyo first, records it as gone, then deletes it in GROS', async () => {
      const { mine, service } = stores()
      mocks.flowNow.mockResolvedValue('gone')
      await expect(click()).rejects.toThrow('redirect:/journey')
      expect(mocks.flowNow).toHaveBeenCalledWith({}, 'FlwNew1')
      expect(service.rpc).toHaveBeenCalledWith('mark_journey_flow_sending', {
        t: tenant,
        flow: flowId,
        klaviyo_flow: 'FlwNew1',
        sending: 'gone',
        actor: owner.userId
      })
      expect(mine.rpc).toHaveBeenCalledWith('cancel_journey_flow', {
        t: tenant,
        flow: flowId
      })
    })
    it('keeps a flow that is still in Klaviyo, or that Klaviyo cannot be asked about', async () => {
      const { mine, service } = stores()
      mocks.flowNow.mockResolvedValue({ status: 'draft', archived: false })
      expect((await click()).error).toContain('still in your Klaviyo')
      mocks.flowNow.mockRejectedValue(new Error('down'))
      expect((await click()).error).toContain('Nothing was removed')
      expect(service.rpc).not.toHaveBeenCalled()
      expect(mine.rpc).not.toHaveBeenCalledWith(
        'cancel_journey_flow',
        expect.anything()
      )
    })
    it('deletes nothing when it cannot record that the flow is gone', async () => {
      const { mine, service } = stores()
      service.rpc.mockResolvedValue({ data: false, error: null })
      mocks.flowNow.mockResolvedValue('gone')
      expect((await click()).error).toContain('could not be removed')
      expect(mine.rpc).not.toHaveBeenCalledWith(
        'cancel_journey_flow',
        expect.anything()
      )
    })
    it('is the owner’s only, and only for a saved flow', async () => {
      stores()
      mocks.context.mockResolvedValueOnce({ ...owner, tenantRole: 'staff' })
      expect((await click()).error).toBe(
        'Only the workspace owner can do this.'
      )
      mocks.db.mockResolvedValue(
        db([{ ...row(...(both as [object?, object?])), save: null }])
      )
      expect((await click()).error).toBe('Reload the page and try again.')
      expect(mocks.flowNow).not.toHaveBeenCalled()
    })
  })
})

describe('the Smart Sending switches (FLOW-104, FLOW-115)', () => {
  const sending = (smartSending: boolean, textSmartSending: boolean) => ({
    smartSending,
    textSmartSending
  })
  it('says what each does and that a saved flow keeps its setting', () => {
    render(
      <FlowSendingCard view={{ sending: sending(true, false), owner: true }} />
    )
    const card = screen.getByRole('region', { name: 'Flow emails and texts' })
    expect(
      within(card).getByText('Smart Sending for emails is on')
    ).toBeVisible()
    expect(
      within(card).getByText('Smart Sending for texts is off')
    ).toBeVisible()
    expect(
      within(card).getByText(/already\s+there keeps the setting/)
    ).toBeVisible()
    expect(
      within(card).getByRole('button', {
        name: 'Turn off: Smart Sending for emails'
      })
    ).toBeVisible()
    expect(
      within(card).getByRole('button', {
        name: 'Turn on: Smart Sending for texts'
      })
    ).toBeVisible()
  })
  it('offers them to the owner only', () => {
    render(
      <FlowSendingCard view={{ sending: sending(false, true), owner: false }} />
    )
    expect(screen.getByText('Smart Sending for emails is off')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('never shows a guess when the setting could not be read', () => {
    render(<FlowSendingCard view={{ sending: null, owner: true }} />)
    expect(screen.getByText(/could not read this setting/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  describe('the click', () => {
    const click = (enabled: string, channel = 'email') =>
      setSmartSending({}, form({ enabled, channel }))
    it('saves the owner’s choice through the owner-only command', async () => {
      const mine = db()
      mocks.db.mockResolvedValue(mine)
      expect((await click('off')).message).toBe(
        'Smart Sending for emails is off for flows GROS saves from now on.'
      )
      expect(mine.rpc).toHaveBeenCalledWith('set_journey_smart_sending', {
        t: tenant,
        enabled: false
      })
      expect((await click('on')).message).toContain('is on')
      expect((await click('off', 'text')).message).toBe(
        'Smart Sending for texts is off for flows GROS saves from now on.'
      )
      expect(mine.rpc).toHaveBeenLastCalledWith(
        'set_journey_text_smart_sending',
        { t: tenant, enabled: false }
      )
    })
    it('refuses staff, a made-up value and a failed save in plain words', async () => {
      const mine = db()
      mocks.db.mockResolvedValue(mine)
      mocks.context.mockResolvedValueOnce({ ...owner, tenantRole: 'staff' })
      expect((await click('off')).error).toBe(
        'Only the workspace owner can do this.'
      )
      expect((await click('maybe')).error).toBe(
        'Reload the page and try again.'
      )
      expect((await click('on', 'push')).error).toBe(
        'Reload the page and try again.'
      )
      expect(mine.rpc).not.toHaveBeenCalled()
      mine.rpc.mockResolvedValueOnce({
        data: null,
        error: { code: '42501' }
      } as never)
      expect((await click('off')).error).toBe(
        'Only the workspace owner can do this.'
      )
    })
  })

  it('is used when a flow is saved, and a save waits when it cannot be read', async () => {
    vi.stubEnv('JOURNEY_SAVE', 'on')
    mocks.live.mockResolvedValue({ client: {} })
    mocks.save.mockResolvedValue({ state: 'saved', flowId: 'Flw1', note: '' })
    const both = [done, { ...done, subject: 'Questions before you order?' }]
    const settings = (answer: object) => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => answer
      }
      const brand: Record<string, unknown> = {
        select: () => brand,
        eq: () => brand,
        maybeSingle: async () => ({
          data: { domain: 'store.example', brand_name: 'Store' }
        })
      }
      mocks.db.mockResolvedValue({
        ...db([{ ...row(...(both as [object?, object?])), save: null }]),
        from: (table: string) => (table === 'journey_settings' ? q : brand)
      })
    }
    settings({
      data: { smart_sending: false, text_smart_sending: true },
      error: null
    })
    await saveBuiltFlow({}, form({ flow: flowId }))
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({
      smartSending: false,
      textSmartSending: true
    })
    mocks.save.mockClear()
    settings({ data: null, error: { code: 'x' } })
    expect((await saveBuiltFlow({}, form({ flow: flowId }))).error).toBe(
      'GROS could not read your settings. Try again.'
    )
    expect(mocks.save).not.toHaveBeenCalled()
  })
})

describe('a flow with texts on its page (FLOW-115)', () => {
  const words = 'You left something in your cart.'
  const text = (over: object = {}) => ({
    ...row(done, { channel: 'text', wait_hours: 0, wait_minutes: 30 }),
    messages: [
      { ...row(done).messages[0]! },
      {
        ...row().messages[1]!,
        channel: 'text',
        wait_hours: 4,
        wait_minutes: 0,
        ...over
      }
    ]
  })
  const read = async (over: object = {}) =>
    (await builtFlow(db([text(over)]) as never, tenant, flowId))!
  const show = async (over: object = {}, asked = '2') =>
    render(
      <BuiltFlowScreen
        flow={await read(over)}
        asked={asked}
        version={undefined}
        owner
        store={{ name: 'Sample Store', site: 'https://store.example' }}
        changes={[]}
        request={request}
      />
    )

  it('keeps the titles of its plan when messages were taken out (FLOW-118)', async () => {
    const left = text()
    left.messages = [{ ...row().messages[1]!, position: 3, wait_minutes: 30 }]
    const flow = (await builtFlow(
      db([{ ...left, texts: true }]) as never,
      tenant,
      flowId
    ))!
    expect(flow).toMatchObject({ texts: false, withTexts: true })
    expect(flow.emails[0]).toMatchObject({
      position: 3,
      title: 'Common doubts',
      waitMinutes: 30
    })
    expect(messageName(flow.emails[0]!, flow.emails)).toBe('Email 1')
    // The one asked for is gone: another one is open.
    render(
      <BuiltFlowScreen
        flow={flow}
        asked="1"
        version={undefined}
        owner
        store={{ name: 'Sample Store', site: 'https://store.example' }}
        changes={[]}
        request={request}
      />
    )
    expect(
      screen.getByRole('heading', { name: '24 hours 30 minutes, email' })
    ).toBeVisible()
  })

  it('reads a message the owner added, which no plan knows (FLOW-121)', async () => {
    const [first, last] = row(done).messages
    const text = {
      ...first,
      position: 3,
      wait_hours: 4,
      channel: 'text',
      added: true,
      about: 'how Anna makes it',
      status: 'queued'
    }
    const [flow] = await builtFlows(
      db([
        { ...row(done), texts: false, messages: [first, text, last] }
      ]) as never,
      tenant
    )
    // It has a text now, and was built with emails only.
    expect(flow).toMatchObject({ texts: true, withTexts: false, ready: 1 })
    expect(flow!.emails.map((e) => e.title)).toEqual([
      'Their product and a link back',
      'How Anna makes it',
      'Common doubts'
    ])
    expect(messageName(flow!.emails[2]!, flow!.emails)).toBe('Email 2')
  })

  it('reads the channel, the words and the title of a text', async () => {
    const flow = await read({ status: 'awaiting_approval', text: words })
    expect(flow).toMatchObject({ texts: true, ready: 2 })
    expect(flow.emails[1]).toMatchObject({
      channel: 'text',
      title: 'A short reminder',
      text: words
    })
    expect(builtLine(flow)).toBe(
      'GROS built this: 1 email, 1 text ready. Not in Klaviyo yet'
    )
  })

  it('shows the words as a phone does, with the link and the way out', async () => {
    await show({ status: 'awaiting_approval', text: words })
    expect(
      screen.getByRole('link', { name: `Text, 4 hours: ${words}, Ready` })
    ).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('heading', { name: '4 hours, text' })).toBeVisible()
    expect(screen.getByText(/^Sample Store: You left/)).toHaveTextContent(
      `Sample Store: ${words} [link] Reply STOP to opt out`
    )
    expect(screen.queryByTitle('Email')).toBeNull()
    expect(
      screen.getByText(
        /Emails only for people who agreed to emails, texts only for people who agreed to texts/
      )
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Make it friendlier' })
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Bigger photo' })).toBeNull()
  })

  it('opens a text in Claude with its own words, not the design ones', async () => {
    await show()
    const link = screen.getByRole('link', { name: 'Open this text in Claude' })
    const prompt = decodeURIComponent(link.getAttribute('href')!)
    expect(prompt).toContain('submit_text')
    expect(prompt).not.toContain('steal-email-design')
    expect(
      screen.getByText(
        'This text is written in your own Claude. Open it there to start.'
      )
    ).toBeVisible()
  })
})
