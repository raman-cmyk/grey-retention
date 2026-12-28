import { describe, expect, it } from 'vitest'
import type { OffersView } from './page'
import { givenBy, whoGetsWhat } from './who'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const view = (plan: object | null, over: object = {}) =>
  ({
    capPercent: 20,
    codes: [
      { id: id(1), code: 'TEN', percent: 10 },
      { id: id(2), code: 'THIRTY', percent: 30 }
    ],
    offers: [
      { id: id(3), kind: 'gift', label: 'Free sample', code: 'S1', cost: 3 }
    ],
    plan: plan && {
      maxCost: 8,
      neverDiscount: [],
      newVisitor: { kind: 'code', id: id(1) },
      groups: [],
      revision: 1,
      ...plan
    },
    ...over
  }) as unknown as OffersView
const lines = (v: OffersView) =>
  whoGetsWhat(v, (n) => `$${n}`).map((w) => [
    w.key,
    w.card?.label ?? null,
    w.state
  ])

describe('who gets what (POP-OFFER-202)', () => {
  it('says nothing before the owner chose', () => {
    expect(whoGetsWhat(view(null), String)).toEqual([])
  })

  it('gives every group the new visitor’s offer until it has its own', () => {
    const groups = [
      { group: 'big_cart', kind: 'offer', id: id(3), over: 80 },
      // Above the 20% limit now.
      { group: 'bought', kind: 'code', id: id(2), over: null }
    ]
    const v = view({ groups })
    expect(lines(v)).toEqual([
      ['visitor', '10% off', 'own'],
      ['leaving', '10% off', 'same'],
      ['big_cart', 'Free sample', 'own'],
      ['bought', null, 'gone']
    ])
    expect(whoGetsWhat(v, (n) => `$${n}`)[2]!.who).toBe('Cart of $80 or more')
  })

  it('gives nobody a code the connected store does not let work (SHOPIFY-ACCESS)', () => {
    const codes = [{ id: id(1), code: 'TEN', percent: 10, problem: 'missing' }]
    expect(lines(view({}, { codes }))[0]).toEqual(['visitor', null, 'gone'])
  })

  it('asks again when the new visitor’s offer ended; no offer is a choice', () => {
    expect(lines(view({ newVisitor: { kind: 'code', id: id(9) } }))[0]).toEqual(
      ['visitor', null, 'gone']
    )
    expect(lines(view({ newVisitor: { kind: 'none' } }))[0]).toEqual([
      'visitor',
      null,
      'own'
    ])
  })

  it('knows every offer a live popup is giving', () => {
    expect(
      givenBy({
        id: id(8),
        name: 'Quiz',
        offerId: id(1),
        label: '10% off',
        groups: { leaving: id(3) }
      } as unknown as Parameters<typeof givenBy>[0])
    ).toEqual([id(1), id(3)])
  })
})
