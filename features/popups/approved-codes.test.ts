// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ managed: vi.fn(), shopper: vi.fn() }))
vi.mock('@/features/offers/source', async (actual) => ({
  ...(await actual<typeof import('@/features/offers/source')>()),
  SupabaseOfferSource: class {
    managed = mocks.managed
  }
}))
vi.mock('@/features/offers/plan', async (actual) => ({
  ...(await actual<typeof import('@/features/offers/plan')>()),
  readShopperOffers: mocks.shopper
}))
import { approvedCodesOrNull } from './data'

const code = (id: string, over: object = {}) => ({
  id,
  code: id.toUpperCase(),
  percent: 10,
  expiresAt: null,
  ended: false,
  ...over
})

describe('the codes a popup may give', () => {
  it('leaves out one that has ended, is above the limit, or does not work in the store', async () => {
    mocks.shopper.mockResolvedValue({ offers: [], plan: null })
    mocks.managed.mockResolvedValue({
      maxDiscountPercent: 20,
      grossMarginPercent: null,
      marginFloorPercent: null,
      codes: [
        code('good'),
        code('ended', { ended: true }),
        code('high', { percent: 30 }),
        code('missing', { problem: 'missing' }),
        code('other', { problem: 'percent', storePercent: 5 }),
        code('later', {
          startsAt: new Date(Date.now() + 86_400_000).toISOString()
        })
      ]
    })
    const approved = await approvedCodesOrNull({} as never, 't')
    expect(approved?.codes.map((c) => c.id)).toEqual(['good'])
  })
  it('says so when the codes could not be read', async () => {
    mocks.managed.mockResolvedValue(null)
    expect(await approvedCodesOrNull({} as never, 't')).toBeNull()
  })
})
