// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { chosenMix, maxOffersOfTen, slowMonth } from './chosen-mix'
import type { ResultLine } from './read-model'

const now = Date.parse('2026-12-28T12:00:00Z')
const sent = (daysAgo: number, revenue: number | null, over = {}) =>
  ({
    status: 'sent',
    final: true,
    sample: false,
    sentAt: new Date(now - daysAgo * 86_400_000).toISOString(),
    totals: { revenue },
    ...over
  }) as ResultLine
const month = (from: number, revenue: number) =>
  [1, 5, 9].map((d) => sent(from + d, revenue))

describe('a slow month (ONB-NEW-001)', () => {
  it('is the last 30 days well below the 30 before', () => {
    expect(slowMonth([...month(0, 100), ...month(30, 200)], now)).toBe(true)
    expect(slowMonth([...month(0, 190), ...month(30, 200)], now)).toBe(false)
    expect(slowMonth([...month(0, 300), ...month(30, 200)], now)).toBe(false)
  })
  it('is never said from too little, samples or orders not read', () => {
    expect(slowMonth([], now)).toBe(false)
    expect(slowMonth([sent(1, 1), ...month(30, 200)], now)).toBe(false)
    expect(slowMonth(month(30, 200), now)).toBe(false)
    const odd = [
      sent(1, 1, { sample: true }),
      sent(2, 1, { final: false }),
      sent(3, null),
      sent(4, 1, { status: 'draft' }),
      sent(5, 1, { sentAt: null })
    ]
    expect(slowMonth([...odd, ...month(30, 200)], now)).toBe(false)
  })
})

describe('the owner’s own mix in a plan (ONB-NEW-001)', () => {
  const total = (m: Record<string, number>) =>
    Object.values(m).reduce((a, b) => a + b, 0)
  it('keeps his shares over the plan’s emails', () => {
    const mix = { offer: 2, product: 4, education: 2, story: 2 }
    expect(chosenMix(mix, { emails: 10, maxOffers: 4 })).toEqual(mix)
    const small = chosenMix(mix, { emails: 5, maxOffers: 2 })
    expect(small).toEqual({ offer: 1, product: 2, education: 1, story: 1 })
  })
  it('never plans more offers than the plan’s rules allow', () => {
    const mix = { offer: 4, product: 6, education: 0, story: 0 }
    const counts = chosenMix(mix, { emails: 10, maxOffers: 0 })
    expect(counts.offer).toBe(0)
    expect(total(counts)).toBe(10)
  })
  it('moves two of ten to offers in a slow month, within the cap', () => {
    const calm = { offer: 0, product: 5, education: 0, story: 5 }
    expect(
      chosenMix(calm, { emails: 10, maxOffers: 4, slow: true }).offer
    ).toBe(2)
    const many = { offer: maxOffersOfTen, product: 6, education: 0, story: 0 }
    expect(
      chosenMix(many, { emails: 10, maxOffers: 10, slow: true }).offer
    ).toBe(maxOffersOfTen)
    // His saved mix itself never changes.
    expect(calm.offer).toBe(0)
  })
})
