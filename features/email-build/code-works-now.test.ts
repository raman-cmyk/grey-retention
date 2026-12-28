// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import type { OfferSource } from '@/features/offers/source'
import { codeWorksNow } from './build'

const sendAt = '2026-12-28T10:00:00Z'
const end = '2027-01-10T23:59:59.000Z'
const source = (code: object | null): OfferSource =>
  ({
    offers: async () => ({
      maxDiscountPercent: 20,
      codes: code
        ? [{ code: 'SAVE10', percent: 10, expiresAt: null, ...code }]
        : []
    })
  }) as unknown as OfferSource
const works = (
  code: object | null,
  shown: { percent: number; expiresAt: string | null } | null
) => codeWorksNow('SAVE10', source(code), 't', sendAt, shown)

describe('whether an email’s code still gives what it says', () => {
  it('refuses another percent, another end, or a code that is gone', async () => {
    expect(await works({}, { percent: 10, expiresAt: null })).toBe('ok')
    expect(await works({ percent: 15 }, { percent: 10, expiresAt: null })).toBe(
      'unsafe'
    )
    // The owner set an end the email does not name.
    expect(
      await works({ expiresAt: end }, { percent: 10, expiresAt: null })
    ).toBe('unsafe')
    expect(await works(null, { percent: 10, expiresAt: null })).toBe('unsafe')
  })
  it('keeps an email that names no end when only Shopify knows of one (SHOPIFY-ACCESS)', async () => {
    const learnt = { expiresAt: end, storeEnd: true }
    expect(await works(learnt, { percent: 10, expiresAt: null })).toBe('ok')
    // One that names an end must name the right one.
    expect(
      await works(learnt, { percent: 10, expiresAt: '2027-01-05T23:59:59Z' })
    ).toBe('unsafe')
    expect(await works(learnt, { percent: 10, expiresAt: end })).toBe('ok')
  })
})
