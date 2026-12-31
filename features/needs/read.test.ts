// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
// ONB-202 makes this file; its rule here is only a stand-in for the test.
vi.mock('@/features/onboarding/catalog/non-product', () => ({
  isNonProduct: (p: { title: string }) => /gift card/i.test(p.title)
}))
import { klaviyoGate } from '@/features/popups/klaviyo-gate'
import { readNeedFacts, readNeeds } from './read'

const tenant = '00000000-0000-4000-8000-000000000101'
const run = '00000000-0000-4000-8000-000000000901'
const owner = '00000000-0000-4000-8000-000000000201'
const now = Date.parse('2026-12-28T12:00:00Z')
const ago = (ms: number) => new Date(now - ms).toISOString()
const hour = 3_600_000

type Reply = { data?: unknown; error: unknown }
type Call = { table: string; steps: [string, ...unknown[]][] }
type Answer = (call: Call) => unknown
type Tables = Record<string, unknown>

/** A client answering per table; a function answers from the call's filters. */
function client(tables: Tables, fail: string[] = [], code = '42501') {
  const calls: Call[] = []
  const reply = (call: Call, single: boolean): Reply => {
    if (fail.includes(call.table)) return { data: null, error: { code } }
    const saved = tables[call.table]
    const value =
      typeof saved === 'function' ? (saved as Answer)(call) : (saved ?? null)
    if (single)
      return {
        data: Array.isArray(value) ? (value[0] ?? null) : value,
        error: null
      }
    return {
      data: value === null ? [] : Array.isArray(value) ? value : [value],
      error: null
    }
  }
  const from = (table: string) => {
    const call: Call = { table, steps: [] }
    calls.push(call)
    const link: Record<string, unknown> = {}
    for (const step of [
      'select',
      'eq',
      'in',
      'or',
      'is',
      'not',
      'like',
      'gt',
      'order',
      'limit',
      'range'
    ])
      link[step] = (...args: unknown[]) => {
        call.steps.push([step, ...args])
        return link
      }
    link.maybeSingle = async () => reply(call, true)
    link.then = (ok: (r: Reply) => unknown, bad: (e: unknown) => unknown) =>
      Promise.resolve(reply(call, false)).then(ok, bad)
    return link
  }
  const rpc = async (fn: string, args: unknown) => {
    calls.push({ table: fn, steps: [['rpc', args]] })
    if (fail.includes(fn)) return { data: null, error: { code } }
    // As the command answers: the few facts, never a sign-up.
    if (fn === 'need_popup_facts' && !(fn in tables)) {
      const since = (args as { key_since: string | null }).key_since
      return {
        data: {
          keyRefused: !!since && !!(tables.popup_signups as unknown[])?.length,
          popups: tables.brand_popups ?? []
        },
        error: null
      }
    }
    return { data: tables[fn] ?? null, error: null }
  }
  return { db: { from, rpc } as never, calls }
}

const filter = (call: Call, column: string) =>
  (column === 'tenant_id' &&
    call.steps[0]?.[0] === 'rpc' &&
    (call.steps[0][1] as { t: string }).t) ||
  call.steps.find(([s, c]) => s === 'eq' && c === column)?.[2]

const product = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  external_id: 'e1',
  title: 'Cedar candle',
  url: 'https://cedarlane.example/products/candle',
  price_minor: 2000,
  currency: 'USD',
  compare_at_minor: null,
  compare_at_is_sale: false,
  image_url: 'https://cdn.shopify.com/s/files/1/candle.jpg',
  featurable: true,
  hidden_reason: null,
  units_30d: 1,
  units_90d: 2,
  bestseller_rank: 1,
  launched_at: null,
  new_arrival: false,
  stock: 5,
  stock_known: true,
  ...over
})
const photo = (over: Record<string, unknown> = {}) => ({
  url: 'https://cdn.shopify.com/s/files/1/candle.jpg',
  status: 'done',
  attempts: 1,
  checked_by: 'model',
  has_text: false,
  text_coverage: 0,
  photo_type: 'product',
  has_badges_or_arrows: false,
  has_watermark: false,
  focal_x: 0.5,
  focal_y: 0.5,
  ...over
})
const popup = (over: Record<string, unknown> = {}) => ({
  id: 'pop1',
  status: 'published',
  published_at: ago(48 * hour),
  installed_seen_at: null,
  ...over
})
const profile = {
  domain: 'www.cedarlane.example',
  voice: '',
  revision: 2,
  approved_revision: null,
  synthetic: false
}
/** A real brand with everything in place. */
const full: Tables = {
  brand_profiles: profile,
  onboarding_steps: { brand_site: 'cedarlane.example', finished_at: null },
  workspace_connections: {
    status: 'connected',
    mode: 'live',
    account_label: 'Cedar Lane',
    credential_hint: null,
    updated_at: ago(90 * 24 * hour)
  },
  klaviyo_credentials: {
    key_hint: 'x',
    status: 'active',
    checked_at: ago(hour),
    later_missing: [],
    klaviyo_account_id: 'ACC1'
  },
  klaviyo_mcp_connections: {
    account_id: 'ACC1',
    revision: 3,
    refused_revision: null
  },
  brand_offers: {
    max_discount_percent: 20,
    gross_margin_percent: null,
    margin_floor_percent: null,
    revision: 1
  },
  discount_codes: [
    { id: 'c1', code: 'WELCOME10', percent: 10, expires_at: null },
    { id: 'c2', code: 'BIG50', percent: 50, expires_at: null },
    {
      id: 'c3',
      code: 'OLD5',
      percent: 5,
      expires_at: '2020-01-01T00:00:00Z'
    }
  ],
  catalog_status: { live: true },
  products: [product()],
  brand_logos: {
    domain: 'cedarlane.example',
    on_light: 'https://cdn.shopify.com/s/files/1/l.png',
    on_dark: 'https://cdn.shopify.com/s/files/1/d.png'
  },
  brand_kits: { colors: ['#112233', '#AABBCC', '#aabbcc', 'red'] },
  brand_photo_checks: [photo()],
  brand_books: [
    {
      content: { observed: { voice: ['Warm'], customers: { who: ['Homes'] } } }
    }
  ],
  brand_findings: (call: Call) => [
    {
      source: filter(call, 'topic') === 'tone' ? 'klaviyo_history' : 'reviews',
      topic: filter(call, 'topic'),
      pass: 'model',
      confidence: 0.9
    }
  ],
  brand_angles: [{ state: 'approved' }, { state: 'suggested' }],
  competitor_subscriptions: [{ id: 's1' }],
  popup_store_embeds: {
    public_id: 'gs_1',
    installed_seen_at: ago(48 * hour),
    installed_origin: 'https://cedarlane.example',
    last_seen_at: ago(hour)
  },
  brand_popups: [popup()],
  tenant_memberships: [{ profile_id: owner }],
  profiles: [{ id: owner }],
  client_design_credentials: [
    { refresh_expires: ago(-240 * hour), revoked_at: null }
  ]
}
const job = (kind: string, status: string, age = hour) => ({
  job_runs: (call: Call) =>
    filter(call, 'kind') === kind ? [{ status, updated_at: ago(age) }] : []
})
async function facts(over: Tables = {}, fail: string[] = [], code?: string) {
  const { db, calls } = client({ ...full, ...over }, fail, code)
  return { facts: await readNeedFacts(db, tenant, { service: db, now }), calls }
}
/** The same as a signed-in member, with no service client. */
async function memberFacts(over: Tables = {}, fail: string[] = []) {
  const { db, calls } = client({ ...full, ...over }, fail)
  return { facts: await readNeedFacts(db, tenant, { now }), calls }
}
const both = [
  ['the service client', facts],
  ['a member', memberFacts]
] as const

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubEnv('KLAVIYO_MODE', 'live')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('readNeedFacts', () => {
  it('reads a brand with everything in place', async () => {
    const { facts: f, calls } = await facts()
    expect(f).toEqual({
      klaviyo: { state: 'working', chatEnded: false },
      website: { domain: 'cedarlane.example', confirmed: true, reading: false },
      offerLimit: { percent: 20 },
      products: { showable: 1, withPhoto: 1, stockKnown: 1, reading: false },
      logo: { onLight: true, onDark: true, reading: false },
      colors: { count: 2, reading: false },
      photos: { clean: 1, waiting: 0, failed: 0 },
      voice: { ready: true, source: 'From your past emails', reading: false },
      customers: { ready: true, source: 'From your reviews', reading: false },
      angles: { available: true, approved: 1, waiting: 1 },
      rivals: { following: 1 },
      storeLine: { installed: true, lastSeenAt: ago(hour), popupId: 'pop1' },
      // 50% is over the limit and one code has ended.
      codes: { usable: 1 },
      claude: { state: 'connected' }
    })
    // The service client has no row rules: every read names the workspace.
    for (const c of calls) {
      if (c.table === 'profiles') continue
      expect(filter(c, 'tenant_id'), c.table).toBe(tenant)
    }
  })

  it('makes only the failed fact unread, and never throws', async () => {
    const { facts: f } = await facts({}, ['competitor_subscriptions'])
    expect(f.rivals).toBeNull()
    expect(Object.values(f).filter((v) => v === null)).toHaveLength(1)
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('"fact":"rivals","code":"42501"')
    )
  })

  it.each([
    ['brand_logos', 'logo'],
    ['brand_kits', 'colors'],
    ['brand_photo_checks', 'photos'],
    ['popup_store_embeds', 'storeLine'],
    ['discount_codes', 'codes'],
    ['onboarding_steps', 'website'],
    ['client_design_credentials', 'claude'],
    ['brand_angles', 'angles']
  ])('%s unread makes only %s null', async (table, name) => {
    const { facts: f } = await facts({}, [table])
    const unread = Object.entries(f).filter(([, v]) => v === null)
    expect(unread.map(([k]) => k)).toEqual([name])
  })

  it('needs the popup facts for both the key and the store line', async () => {
    const names = (f: object) =>
      Object.entries(f)
        .filter(([, v]) => v === null)
        .map(([k]) => k)
    expect(names((await facts({}, ['need_popup_facts'])).facts)).toEqual([
      'klaviyo',
      'storeLine'
    ])
    // An answer of another shape is not "no popups".
    expect(names((await facts({ need_popup_facts: {} })).facts)).toEqual([
      'klaviyo',
      'storeLine'
    ])
    for (const table of ['popup_signups', 'brand_popups'])
      expect(names((await memberFacts({}, [table])).facts)).toEqual([
        'klaviyo',
        'storeLine',
        // Only the service client reads the Claude sign-ins.
        'claude'
      ])
  })

  it('reads the popup tables only through the command as the service', async () => {
    const read = (calls: Call[]) =>
      calls
        .map((c) => c.table)
        .filter((t) =>
          ['popup_signups', 'brand_popups', 'need_popup_facts'].includes(t)
        )
        .sort()
    const { calls } = await facts()
    expect(read(calls)).toEqual(['need_popup_facts'])
    expect(calls.find((c) => c.table === 'need_popup_facts')!.steps).toEqual([
      ['rpc', { t: tenant, key_since: ago(90 * 24 * hour) }]
    ])
    const member = await memberFacts()
    expect(read(member.calls)).toEqual(['brand_popups', 'popup_signups'])
    for (const c of member.calls)
      expect(filter(c, 'tenant_id'), c.table).toBe(tenant)
  })

  it('gives every fact null when nothing can be read', async () => {
    const throwing = {
      from: () => {
        throw new Error('down')
      },
      rpc: async () => {
        throw new Error('down')
      }
    } as never
    const f = await readNeedFacts(throwing, tenant, { service: throwing, now })
    expect(Object.values(f).every((v) => v === null)).toBe(true)
    const needs = await readNeeds(throwing, tenant, { service: throwing, now })
    expect(needs.every((n) => n.unread && n.state === 'checking')).toBe(true)
  })
})

describe('klaviyo', () => {
  const link = full.workspace_connections as object
  const key = full.klaviyo_credentials as object
  const chat = full.klaviyo_mcp_connections as object
  it.each([
    ['no connection', { workspace_connections: null }, 'none'],
    [
      'disconnected',
      { workspace_connections: { ...link, status: 'disconnected' } },
      'none'
    ],
    [
      'a sample connection',
      { workspace_connections: { ...link, mode: 'sample' } },
      'none'
    ],
    [
      'expired',
      { workspace_connections: { ...link, status: 'expired' } },
      'refused'
    ],
    [
      'a refused key',
      { klaviyo_credentials: { ...key, status: 'revoked' } },
      'refused'
    ]
  ])('%s', async (_, over, state) => {
    expect((await facts(over)).facts.klaviyo).toEqual({
      state,
      chatEnded: false
    })
  })

  it.each(both)(
    'a sign-up refused since it was connected, read by %s',
    async (_, read) => {
      expect(
        (await read({ popup_signups: [{ id: 'x' }] })).facts.klaviyo
      ).toEqual({ state: 'refused', chatEnded: false })
      expect((await read()).facts.klaviyo?.state).toBe('working')
    }
  )

  it('asks for refused sign-ups exactly as the popup builder does', async () => {
    const mine = await memberFacts()
    const gate = client(full)
    await klaviyoGate(gate.db, tenant)
    const steps = (calls: Call[]) =>
      calls.find((c) => c.table === 'popup_signups')!.steps
    expect(steps(mine.calls)).toEqual(steps(gate.calls))
  })

  it('is a sample while live Klaviyo is off', async () => {
    vi.stubEnv('KLAVIYO_MODE', 'fake')
    expect((await facts()).facts.klaviyo).toEqual({
      state: 'sample',
      chatEnded: false
    })
  })

  it('says the chat sign-in ended only when that is sure', async () => {
    const ended = async (over: object | null) =>
      (
        await facts({
          klaviyo_mcp_connections: over && { ...chat, ...over }
        })
      ).facts.klaviyo?.chatEnded
    expect(await ended(null)).toBe(false)
    // Ran out, also with a renewal that never finished: not proof.
    expect(
      await ended({ expires_at: ago(48 * hour), refresh_until: ago(24 * hour) })
    ).toBe(false)
    // Klaviyo refused to renew this very sign-in.
    expect(await ended({ refused_revision: 3 })).toBe(true)
    // He signed in again since.
    expect(await ended({ revision: 4, refused_revision: 3 })).toBe(false)
    expect(await ended({ account_id: 'OTHER' })).toBe(true)
  })

  it('keeps the key’s state when the chat sign-in cannot be read', async () => {
    const { facts: f } = await facts({}, ['klaviyo_mcp_connections'])
    expect(f.klaviyo).toEqual({ state: 'working', chatEnded: false })
  })

  it('a member without the service client uses the status command', async () => {
    const status = {
      configured: true,
      matched: false,
      authorizedAt: null,
      expiresAt: null
    }
    const { db, calls } = client({
      ...full,
      klaviyo_mcp_connection_status: status
    })
    const f = await readNeedFacts(db, tenant, { now })
    expect(f.klaviyo).toEqual({ state: 'working', chatEnded: true })
    expect(f.claude).toBeNull()
    const read = new Set(calls.map((c) => c.table))
    expect(read.has('klaviyo_mcp_connections')).toBe(false)
    expect(read.has('client_design_credentials')).toBe(false)
  })
})

describe('website', () => {
  it('waits for the owner’s yes, unless setup was finished or never asked', async () => {
    const other = { brand_site: 'old.example', finished_at: null }
    expect(
      (
        await facts({
          onboarding_steps: other,
          ...job('brand.read_site', 'queued')
        })
      ).facts.website
    ).toEqual({ domain: 'cedarlane.example', confirmed: false, reading: true })
    expect(
      (
        await facts({
          onboarding_steps: { brand_site: null, finished_at: ago(hour) }
        })
      ).facts.website?.confirmed
    ).toBe(true)
    // A workspace from before setup existed has no row.
    expect(
      (await facts({ onboarding_steps: null })).facts.website?.confirmed
    ).toBe(true)
    expect(
      (await facts({ brand_profiles: { ...profile, domain: '' } })).facts
        .website
    ).toEqual({ domain: null, confirmed: false, reading: false })
  })
})

describe('products', () => {
  const none = { showable: 0, withPhoto: 0, stockKnown: 0 }
  it('leaves out what is not a product or not shown, and counts a missing photo', async () => {
    const { facts: f } = await facts({
      products: [
        product({ stock_known: false }),
        product({ title: 'Gift card' }),
        product({
          title: 'Pine candle',
          image_url: null,
          featurable: false,
          hidden_reason: 'no_image'
        }),
        product({
          title: 'Hidden',
          featurable: false,
          hidden_reason: 'unpublished'
        })
      ]
    })
    expect(f.products).toEqual({
      showable: 2,
      withPhoto: 1,
      stockKnown: 1,
      reading: false
    })
  })

  it('never counts a sample catalog or its photos for a real brand', async () => {
    const sample = { catalog_status: { live: false } }
    const real = (await facts(sample)).facts
    expect(real.products).toEqual({ ...none, reading: false })
    expect(real.photos).toEqual({ clean: 0, waiting: 0, failed: 0 })
    const demo = await facts({
      ...sample,
      brand_profiles: { ...profile, synthetic: true }
    })
    expect(demo.facts.products?.showable).toBe(1)
    expect(
      filter(
        demo.calls.find((c) => c.table === 'products')!,
        'synthetic'
      )
    ).toBe(true)
  })

  it('is being read while a read is open or a new connection waits for one', async () => {
    const empty = { catalog_status: null }
    const reading = async (over: Tables) =>
      (await facts({ ...empty, ...over })).facts.products?.reading
    expect(await reading(job('brand.read_catalog', 'running'))).toBe(true)
    const fresh = {
      workspace_connections: {
        ...(full.workspace_connections as object),
        updated_at: ago(hour)
      }
    }
    expect(await reading(fresh)).toBe(true)
    // Never "being read" for ever: failed, stuck, or never started.
    expect(
      await reading({ ...fresh, ...job('brand.read_catalog', 'failed') })
    ).toBe(false)
    expect(await reading(job('brand.read_catalog', 'queued', 72 * hour))).toBe(
      false
    )
    expect(await reading({})).toBe(false)
  })
})

describe('look', () => {
  it('never takes a logo from another website', async () => {
    const { facts: f } = await facts({
      brand_logos: {
        ...(full.brand_logos as object),
        domain: 'old.example'
      },
      ...job('brand.read_site', 'leased')
    })
    expect(f.logo).toEqual({ onLight: false, onDark: false, reading: true })
  })

  it('knows when the site’s read is only for this website', async () => {
    const { calls } = await facts({ brand_logos: null })
    const read = calls.find(
      (c) => c.table === 'job_runs' && filter(c, 'kind') === 'brand.read_site'
    )!
    expect(filter(read, 'input->>domain')).toBe('cedarlane.example')
  })

  it('leaves the logo unread when it is not known whether a read is open', async () => {
    const { facts: f } = await facts({ brand_logos: null }, ['job_runs'])
    expect(f.logo).toBeNull()
    expect(f.colors).toEqual({ count: 2, reading: false })
  })

  it('counts the colors found on this website until he picked his own (UI-BRAND-12)', async () => {
    const found = async (domain: string, kit: object = { colors: [] }) =>
      (
        await facts({
          brand_kits: kit,
          brand_site_colors: { domain, colors: ['#1d3b2f', '#c45b3c'] }
        })
      ).facts.colors
    expect(await found('cedarlane.example')).toMatchObject({ found: 2 })
    // One color, and it is his main one: nothing left to pick.
    const picked = { colors: ['#1d3b2f'], main_color: '#1d3b2f' }
    expect(await found('cedarlane.example', picked)).not.toHaveProperty('found')
    expect(await found('other.example')).not.toHaveProperty('found')
  })

  it('sorts photos into clean, waiting and out of tries', async () => {
    const photos = async (...rows: object[]) =>
      (await facts({ brand_photo_checks: rows })).facts.photos
    expect(
      await photos(
        photo({ has_text: true, text_coverage: 0.3 }),
        photo({ status: 'pending' }),
        photo({ status: 'failed', attempts: 2 }),
        photo({ status: 'failed', attempts: 4 })
      )
    ).toEqual({ clean: 0, waiting: 2, failed: 1 })
    expect(await photos(photo({ checked_by: 'sample' }))).toMatchObject({
      clean: 1
    })
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(await photos(photo({ checked_by: 'sample' }))).toEqual({
      clean: 0,
      waiting: 1,
      failed: 0
    })
  })

  it('asks for this brand’s photos only, in small groups', async () => {
    const products = Array.from({ length: 300 }, (_, i) =>
      product({
        id: `p${i}`,
        image_url: `https://cdn.shopify.com/s/files/1/${i}.jpg`
      })
    )
    const { calls } = await facts({ products, brand_photo_checks: [] })
    const groups = calls
      .filter((c) => c.table === 'brand_photo_checks')
      .map((c) => c.steps.find(([s]) => s === 'in')![2] as string[])
    expect(Math.max(...groups.map((g) => g.length))).toBeLessThanOrEqual(40)
    expect(new Set(groups.flat()).size).toBe(300)
    // One clean photo is enough: the rest is not asked for.
    const found = await facts({ products })
    expect(
      found.calls.filter((c) => c.table === 'brand_photo_checks')
    ).toHaveLength(6)
  })

  it('has photos on the way while the site is first read', async () => {
    const { facts: f } = await facts({
      catalog_status: null,
      brand_photo_sets: { domain: 'cedarlane.example', run_id: run },
      brand_photos: [],
      ...job('brand.read_site', 'queued')
    })
    expect(f.photos).toEqual({ clean: 0, waiting: 1, failed: 0 })
  })
})

describe('understanding', () => {
  it('counts the owner’s voice only once approved', async () => {
    const voice = async (row: object) =>
      (
        await facts({
          brand_profiles: { ...profile, voice: 'Warm', ...row },
          brand_books: []
        })
      ).facts.voice
    expect(await voice({ approved_revision: 2 })).toEqual({
      ready: true,
      source: 'Approved by you',
      reading: false
    })
    expect(await voice({})).toEqual({
      ready: false,
      source: null,
      reading: false
    })
  })

  it('is being read while the book is written, and skips a sample book', async () => {
    const { facts: f } = await facts({
      brand_books: [
        {
          content: {
            sample: true,
            observed: { voice: ['x'], customers: { who: ['y'] } }
          }
        }
      ],
      ...job('brand.write_book', 'queued')
    })
    expect(f.voice).toEqual({ ready: false, source: null, reading: true })
    expect(f.customers).toEqual({ ready: false, source: null, reading: true })
  })
})

describe('angles, offers, the store line and Claude', () => {
  it.each(['PGRST205', '42P01'])(
    'an app without the angle list (%s) says so',
    async (code) => {
      expect((await facts({}, ['brand_angles'], code)).facts.angles).toEqual({
        available: false,
        approved: 0,
        waiting: 0
      })
    }
  )

  describe.each(both)('angles that wait, read by %s', (_, read) => {
    it('counts what the Angles page offers, not one whose emails are to be read again', async () => {
      const { facts: f, calls } = await read({
        brand_angles: [
          { id: 'a1', state: 'suggested', ad_source: null },
          { id: 'a2', state: 'suggested', ad_source: null },
          { id: 'a3', state: 'suggested', ad_source: 'ads_library' }
        ],
        klaviyo_campaigns: [{ angle_id: 'a1' }, { angle_id: 'a1' }]
      })
      expect(f.angles).toEqual({ available: true, approved: 0, waiting: 2 })
      expect(
        calls.find((c) => c.table === 'klaviyo_campaigns')!.steps
      ).toContainEqual(['not', 'angle_read_at', 'is', null])
    })

    it('says nothing waits while every email is to be read again', async () => {
      const { facts: f } = await read({
        brand_angles: [{ id: 'a1', state: 'suggested', ad_source: null }],
        klaviyo_campaigns: []
      })
      expect(f.angles).toEqual({ available: true, approved: 0, waiting: 0 })
    })
  })

  it('tells no limit from a limit of 0', async () => {
    expect((await facts({ brand_offers: [] })).facts.offerLimit).toEqual({
      percent: null
    })
    expect(
      (await facts({ brand_offers: { max_discount_percent: 0 } })).facts
        .offerLimit
    ).toEqual({ percent: 0 })
  })

  describe.each(both)('the store line, read by %s', (_, read) => {
    const line = async (embed: object | null, brand_popups: object[]) =>
      (await read({ popup_store_embeds: embed, brand_popups })).facts.storeLine
    const draft = popup({ id: 'draft', status: 'draft', published_at: null })

    it('is not there before the store first asked', async () => {
      const none = { installed: false, lastSeenAt: null }
      expect(await line(null, [])).toEqual({ ...none, popupId: null })
      expect(
        await line({ public_id: 'gs_1', installed_seen_at: null }, [popup()])
      ).toEqual({ ...none, popupId: 'pop1' })
      // Its page is the live popup's, else the newest one's.
      expect((await line(null, [draft, popup()]))?.popupId).toBe('pop1')
      expect((await line(null, [draft]))?.popupId).toBe('draft')
    })

    it('counts a live popup’s own older line, and never calls it silent', async () => {
      const seen = { installed_seen_at: ago(90 * 24 * hour) }
      const old = popup({ ...seen, published_at: ago(100 * 24 * hour) })
      expect(await line(null, [old])).toEqual({
        installed: true,
        lastSeenAt: null,
        popupId: 'pop1'
      })
      // A paused popup's old line proves nothing.
      expect(
        (await line(null, [popup({ ...seen, status: 'paused' })]))?.installed
      ).toBe(false)
    })

    it('counts silence only while a popup is live', async () => {
      const embed = {
        public_id: 'gs_1',
        installed_seen_at: ago(60 * 24 * hour),
        last_seen_at: ago(30 * 24 * hour)
      }
      const live = (days: number) =>
        popup({ published_at: ago(days * 24 * hour) })
      expect(await line(embed, [draft])).toMatchObject({
        installed: true,
        lastSeenAt: null
      })
      expect((await line(embed, [live(20)]))?.lastSeenAt).toBe(
        ago(20 * 24 * hour)
      )
      expect((await line(embed, [live(40)]))?.lastSeenAt).toBe(
        ago(30 * 24 * hour)
      )
    })
  })

  it('tells a connected Claude from an ended one and none', async () => {
    const claude = async (over: Tables) => (await facts(over)).facts.claude
    const rows = (...client_design_credentials: object[]) => ({
      client_design_credentials
    })
    const old = { refresh_expires: ago(hour), revoked_at: null }
    const revoked = { refresh_expires: ago(-hour), revoked_at: ago(hour) }
    expect(await claude(rows(old))).toEqual({ state: 'ended' })
    expect(await claude(rows(revoked))).toEqual({ state: 'ended' })
    expect(
      await claude(rows(revoked, { ...revoked, revoked_at: null }))
    ).toEqual({ state: 'connected' })
    expect(await claude(rows())).toEqual({ state: 'none' })
    expect(await claude({ tenant_memberships: [] })).toEqual({ state: 'none' })
    expect(await claude({ profiles: [] })).toEqual({ state: 'none' })
  })
})
