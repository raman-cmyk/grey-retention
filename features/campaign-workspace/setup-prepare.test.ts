// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  store: vi.fn(),
  catalog: vi.fn(),
  offers: vi.fn(),
  audiences: vi.fn(),
  reference: vi.fn(),
  client: vi.fn(),
  fresh: vi.fn(),
  history: vi.fn()
}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: m.store })
}))
vi.mock('@/features/offers/source', async (actual) => ({
  ...(await actual<typeof import('@/features/offers/source')>()),
  SupabaseOfferSource: class {
    managed = m.offers
  }
}))
vi.mock('@/features/email-replica/campaign-checks', () => ({
  campaignAudiences: m.audiences,
  sendable: ({ name }: { name: string }) => /engaged.*(?:90|180)/i.test(name)
}))
vi.mock('@/features/connections/klaviyo-reader', () => ({
  klaviyoReader: m.client
}))
vi.mock('@/lib/providers/klaviyo/history', () => ({ readAudiences: m.fresh }))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: m.history
}))
vi.mock('@/features/onboarding/catalog/read', () => ({
  listCatalog: m.catalog
}))
vi.mock('./reference-layout', () => ({ readReferenceOriginal: m.reference }))
import { prepareSetup, setupAudiences, setupOptions } from './setup-prepare'
import type { SetupDb } from './setup-store'
import { setupFixture as input } from '@/tests/fixtures/campaign-setup'
const db = {} as SetupDb,
  now = Date.parse('2026-12-15T00:00:00Z')
beforeEach(() => {
  vi.clearAllMocks()
  m.client.mockResolvedValue(null)
  m.catalog.mockResolvedValue([])
  m.store.mockResolvedValue({
    sample: false,
    timezone: 'America/New_York',
    products: [{ id: 'one', title: 'Our product', featurable: true }]
  })
  m.offers.mockResolvedValue({
    maxDiscountPercent: 15,
    codes: [
      {
        id: 'offer',
        code: 'REAL10',
        percent: 10,
        ended: false,
        expiresAt: '2027-03-01T00:00:00Z'
      },
      { code: 'TOOMUCH', percent: 30, ended: false },
      // Shopify has no such code.
      { code: 'GONE', percent: 10, ended: false, problem: 'missing' }
    ]
  })
  m.audiences.mockResolvedValue([{ id: 'Engaged90', label: 'Engaged 90 days' }])
  m.reference.mockResolvedValue({ id: 'reference' })
})
describe('setup preparation uses current tenant sources', () => {
  it('prepares SMS-only copy without substituting an email audience', async () => {
    m.audiences.mockResolvedValue([])
    const result = await prepareSetup(
      db,
      'tenant',
      'America/New_York',
      { ...input, channel: 'sms', productIds: [], audience: '' },
      now
    )
    expect(result.audience.id).toBe('')
    expect(result.products).toEqual([])
    expect(result.messages).toMatchObject([{ channel: 'sms', skipped: false }])
  })
  it('sends his message to a segment he described, with no product', async () => {
    m.audiences.mockResolvedValueOnce([
      { id: 'Made', label: 'Christmas buyers' }
    ])
    expect(
      await prepareSetup(
        db,
        'tenant',
        'America/New_York',
        {
          ...input,
          channel: 'email_text',
          messageOnly: true,
          productIds: [],
          reference: null,
          audience: 'Made'
        },
        now
      )
    ).toMatchObject({ products: [], audience: { id: 'Made' } })
  })
  it('lets only his own message go without a product, never another email', async () => {
    const prepare = (
      channel: 'email_text' | 'email_design',
      more: { messageOnly?: true; productIds?: string[] } = {
        messageOnly: true
      }
    ) =>
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, channel, productIds: [], reference: null, ...more },
        now
      )
    expect(await prepare('email_text')).toMatchObject({
      products: [],
      audience: { id: 'Engaged90' }
    })
    // GROS-ASK-005: designed too, with the design he picked.
    await expect(prepare('email_design')).rejects.toThrow('Choose a design')
    const designed = (brief: string) =>
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        {
          ...input,
          mode: 'single',
          channel: 'email_design',
          messageOnly: true,
          productIds: [],
          reference: '00000000-0000-4000-8000-000000000001',
          brief
        },
        now
      )
    expect(await designed('We open our studio on January 16.')).toMatchObject({
      products: []
    })
    // His own discount over his max: said now, not after the design.
    await expect(designed('90% off everything.')).rejects.toThrow(
      'the most you allow'
    )
    await expect(prepare('email_design', {})).rejects.toThrow('one product')
    await expect(prepare('email_text', {})).rejects.toThrow('one product')
    // GROS-ASK-004: his words can be about a product he chose.
    expect(
      await prepare('email_text', {
        messageOnly: true,
        productIds: input.productIds
      })
    ).toMatchObject({ products: [{ id: input.productIds[0] }], offer: null })
  })
  it('keeps only the selected product and exact approved offer', async () => {
    expect(
      await prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, offerCode: 'REAL10' },
        now
      )
    ).toMatchObject({
      products: [{ id: 'one', title: 'Our product' }],
      offer: { code: 'REAL10', percent: 10 },
      audience: { id: 'Engaged90' }
    })
    expect(m.store).toHaveBeenCalledWith('tenant', { keep: ['one'] })
  })
  it.each(['FAKE', 'TOOMUCH', 'GONE'])(
    'refuses the unapproved offer %s',
    async (offerCode) => {
      await expect(
        prepareSetup(
          db,
          'tenant',
          'America/New_York',
          { ...input, offerCode },
          now
        )
      ).rejects.toThrow('no longer approved')
    }
  )
  it('says offers that could not be read are unread, never unapproved', async () => {
    m.offers.mockResolvedValue(null)
    const prepare = (offerCode: string | null) =>
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, offerCode },
        now
      )
    const error = await prepare('REAL10').catch((e: unknown) => e)
    expect((error as Error).message).toContain('could not be read')
    expect(error).not.toHaveProperty('need')
    // Without an offer there is nothing to check.
    expect(await prepare(null)).toMatchObject({ offer: null })
  })
  it('prepares a saved setup with an add-on, and never lists one for a new setup', async () => {
    // As `listCatalog`: an add-on comes only when it is asked to stay.
    m.store.mockImplementation(
      async (_: string, { keep }: { keep?: readonly string[] } = {}) => ({
        sample: false,
        timezone: 'America/New_York',
        products: [
          { id: 'one', title: 'Our product', featurable: true },
          ...(keep?.includes('card')
            ? [{ id: 'card', title: 'Gift Card', featurable: true }]
            : [])
        ]
      })
    )
    expect(
      await prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, productIds: ['card'] },
        now
      )
    ).toMatchObject({ products: [{ id: 'card', title: 'Gift Card' }] })
    const options = await setupOptions(db, 'tenant')
    expect(options.products.map((p) => p.id)).toEqual(['one'])
  })
  it('gives each product its catalog photo, and none that is unsafe', async () => {
    m.store.mockResolvedValue({
      sample: false,
      timezone: 'UTC',
      products: ['one', 'two'].map((id) => ({
        id,
        title: id,
        featurable: true
      }))
    })
    m.catalog.mockResolvedValue([
      {
        id: 'one',
        image: 'https://shop.example/one.jpg',
        pushedFirst: true
      },
      { id: 'two', image: 'javascript:alert(1)' }
    ])
    const { products } = await setupOptions(db, 'tenant')
    expect(products[0]).toHaveProperty('image', 'https://shop.example/one.jpg')
    expect(products[1]).not.toHaveProperty('image')
    expect(products[0]).toHaveProperty('pushedFirst', true)
  })
  it('refuses expired offers for the actual send date', async () => {
    await expect(
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, date: '2027-04-01', offerCode: 'REAL10' },
        now
      )
    ).rejects.toThrow('expires')
  })
  it('never falls back to another audience, product or sample store', async () => {
    await expect(
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, audience: 'Everyone' },
        now
      )
    ).rejects.toThrow('verified engaged')
    await expect(
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, productIds: ['foreign'] },
        now
      )
    ).rejects.toThrow('product')
    m.store.mockResolvedValue({ sample: true })
    await expect(
      prepareSetup(db, 'tenant', 'America/New_York', input, now)
    ).rejects.toThrow('real brand')
  })
  it('names what is missing, so the screen can offer the fix', async () => {
    const need = (patch: Partial<typeof input>) =>
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, ...patch },
        now
      )
    await expect(need({ productIds: ['foreign'] })).rejects.toMatchObject({
      need: 'product'
    })
    await expect(need({ offerCode: 'TOOMUCH' })).rejects.toMatchObject({
      need: 'codes'
    })
    m.store.mockResolvedValue({ sample: true })
    await expect(need({})).rejects.toMatchObject({ need: 'klaviyo' })
  })
  it.each([
    ['disconnected', 'klaviyo'],
    ['connected', undefined]
  ])('a catalog never read while Klaviyo is %s', async (status, need) => {
    m.store.mockRejectedValue(
      Object.assign(new Error('x'), { code: 'plan_store_changed' })
    )
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => ({ data: { status }, error: null })
    }
    const error = await prepareSetup(
      { from: () => chain } as unknown as SetupDb,
      'tenant',
      'America/New_York',
      input,
      now
    ).catch((e: unknown) => e)
    expect((error as { need?: string }).need).toBe(need)
  })
  it('revalidates references, timezone and explicit skips', async () => {
    await expect(prepareSetup(db, 'tenant', 'UTC', input, now)).rejects.toThrow(
      'timezone changed'
    )
    await expect(
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, skipped: [0] },
        now
      )
    ).rejects.toThrow('at least one')
    m.reference.mockResolvedValue(null)
    await expect(
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, reference: '00000000-0000-4000-8000-000000000001' },
        now
      )
    ).rejects.toThrow('reference')
  })
  it('refuses ambiguous generic-builder times even when an occurrence was chosen', async () => {
    await expect(
      prepareSetup(
        db,
        'tenant',
        'America/New_York',
        { ...input, date: '2027-11-07', time: '01:30', occurrence: 'later' },
        now
      )
    ).rejects.toThrow('unambiguous')
  })
})

describe('setup audience cache recovery', () => {
  it('reads a real 90-day segment when history is empty and excludes suppressed or inactive segments', async () => {
    m.audiences.mockResolvedValue([])
    m.client.mockResolvedValue({})
    m.history.mockResolvedValue({
      history: { audiences: [{ id: 'suppressed', excludedOnly: true }] }
    })
    m.fresh.mockResolvedValue({
      complete: true,
      skipped: 0,
      records: [
        { id: 'real90', name: 'Engaged 90 days', active: true },
        { id: 'all', name: 'All subscribers', active: true },
        { id: 'inactive', name: 'Engaged 90 days', active: false },
        { id: 'suppressed', name: 'Engaged 180 days', active: true }
      ]
    })
    const worker = {} as SetupDb
    expect(await setupAudiences(db, 'tenant', () => worker)).toEqual([
      { id: 'real90', label: 'Engaged 90 days' }
    ])
    expect(m.client).toHaveBeenCalledWith(worker, 'tenant')
  })
  it('does not trust partial reads or invent a default after a provider failure', async () => {
    m.audiences.mockResolvedValue([])
    m.client.mockResolvedValue({})
    m.fresh.mockResolvedValue({
      complete: false,
      skipped: 0,
      records: [{ id: 'partial', name: 'Engaged 90 days', active: true }]
    })
    expect(await setupAudiences(db, 'tenant', () => db)).toEqual([])
    m.fresh.mockRejectedValue(new Error('unavailable'))
    expect(await setupAudiences(db, 'tenant', () => db)).toEqual([])
  })

  it('never tries the member client for credentials when the worker is unavailable', async () => {
    m.audiences.mockResolvedValue([])
    expect(await setupAudiences(db, 'tenant', () => null)).toEqual([])
    expect(m.client).not.toHaveBeenCalled()
  })
})

it('previews a saved proposed audience without requiring or creating a provider segment', async () => {
  m.audiences.mockResolvedValue([])
  const proposal = {
    words: 'mask customers without recent orders',
    segment: {
      name: 'Mask customers',
      include: [
        {
          kind: 'bought_product' as const,
          products: ['Clay Mask'],
          withinDays: null
        }
      ],
      exclude: [{ kind: 'purchased' as const, atLeast: 1, withinDays: 7 }]
    }
  }
  expect(
    await prepareSetup(
      db,
      'tenant',
      'America/New_York',
      {
        ...input,
        audience: 'gros:proposed-audience',
        audienceProposal: proposal
      },
      now
    )
  ).toMatchObject({
    audience: { id: 'gros:proposed-audience', label: 'Mask customers' }
  })
})
