// @vitest-environment node
import { expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ read: vi.fn(), offers: vi.fn() }))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: mocks.read })
}))
vi.mock('@/features/offers/source', () => ({
  SupabaseOfferSource: class {
    offers = mocks.offers
  }
}))
import { currentCloneFacts } from './clone-current-facts'

const tenant = '11111111-1111-4111-8111-111111111111'
const row = (id: string, title: string, over = {}) => ({
  id,
  title,
  image_url: null,
  url: `https://brand.example/${id}`,
  price_minor: 1000,
  compare_at_minor: null,
  currency: 'USD',
  featurable: true,
  retired_at: null,
  ...over
})

it('offers no add-on to a new plan, and still knows it when checking one (ONB-202)', async () => {
  mocks.read.mockResolvedValue({
    sample: false,
    brand: {},
    facts: { approvedClaims: [] }
  })
  mocks.offers.mockResolvedValue({ maxDiscountPercent: 0, codes: [] })
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: async () => ({
      data: [
        row('shield', 'Package Protection'),
        row('candle', 'Soy candle'),
        row('old', 'Old candle', { retired_at: '2026-12-01T00:00:00Z' })
      ],
      error: null
    })
  }
  const current = await currentCloneFacts(
    { from: () => query } as never,
    {
      tenant_id: tenant,
      request: {
        referenceImage: { base64: 'c291cmNl' },
        archive: { tenantId: tenant, name: 'Sample', assets: [], knowledge: {} }
      }
    } as never,
    { references: {}, categories: {} } as never
  )
  expect(current.products.map((p) => p.id)).toEqual(['candle'])
  expect(current.facts.products.map((p) => [p.id, p.active])).toEqual([
    ['shield', true],
    ['candle', true],
    ['old', false]
  ])
})
