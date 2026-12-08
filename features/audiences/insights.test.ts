import { describe, expect, it } from 'vitest'
import {
  buildInsights,
  minPeople,
  percentile,
  type CustomerData,
  type RawOrder
} from './insights'
import { sampleCustomerData } from './insights-sample'

const now = Date.parse('2026-12-07T12:00:00Z')
const day = 86_400_000
const ago = (days: number) => now - days * day

const order = (
  profile: string,
  daysAgo: number,
  value = 100,
  items = ['Socks'],
  discounted: boolean | null = false
): RawOrder => ({ profile, at: ago(daysAgo), value, items, discounted })

const data = (
  orders: RawOrder[],
  extra: Partial<CustomerData> = {}
): CustomerData => ({
  now,
  currency: 'USD',
  orders,
  ordersComplete: true,
  windowDays: 730,
  clicks: null,
  clicksComplete: true,
  clickDays: 180,
  refunds: null,
  segments: [],
  lists: [],
  ...extra
})

/** `n` customers named `prefix-i`, each with the orders `make` gives. */
const many = (
  prefix: string,
  n: number,
  make: (p: string, i: number) => RawOrder[]
) => Array.from({ length: n }, (_, i) => make(`${prefix}-${i}`, i)).flat()

describe('customer insights (AUD-INSIGHTS-001)', () => {
  it('has nothing to say without orders', () => {
    expect(buildInsights(data([]))).toBeNull()
  })

  it('works out the headline numbers from the orders', () => {
    const insights = buildInsights(
      data([
        order('a', 100, 50),
        order('a', 70, 150),
        order('b', 20, 100),
        order('c', 400, 100),
        order('c', 380, 100),
        order('c', 10, 100)
      ])
    )!
    expect(insights.headline).toMatchObject({
      customers: 3,
      revenue: 600,
      repeatRate: 0.667,
      ltv: 200,
      aov: 100,
      ordersPerCustomer: 2
    })
    // Too few repeat customers for a median gap: never made up.
    expect(insights.headline.daysToSecond).toBeNull()
    expect(insights.headline.repeatRevenueShare).toBe(0.833)
    expect(insights.orderCounts.map((b) => b.customers)).toEqual([
      1, 1, 1, 0, 0
    ])
    expect(insights.ladder).toEqual([0.667, 0.5, 0])
    expect(insights.window).toMatchObject({
      orders: 6,
      complete: true,
      days: 730
    })
  })

  it('puts every customer in exactly one group, first rule first', () => {
    const insights = buildInsights(
      data([
        order('champ', 200),
        order('champ', 100),
        order('champ', 30),
        order('loyal', 150),
        order('loyal', 100),
        order('new', 10),
        order('cool', 100),
        order('risk', 300),
        order('risk', 200),
        order('fade', 250),
        order('lost', 500)
      ])
    )!
    const by = Object.fromEntries(
      insights.groups.map((g) => [g.key, g.customers])
    )
    expect(by).toEqual({
      champions: 1,
      loyal: 1,
      new: 1,
      cooling: 1,
      at_risk: 1,
      fading: 1,
      lost: 1
    })
    expect(insights.groups.reduce((a, g) => a + g.customers, 0)).toBe(7)
  })

  it('leaves a cohort cell empty until its days have passed', () => {
    const insights = buildInsights(
      data([order('x', 5), order('y', 100), order('y', 80)])
    )!
    const current = insights.cohorts.at(-1)!
    expect(current.month).toBe('2026-12')
    expect(current.back.every((v) => v === null)).toBe(true)
    const older = insights.cohorts.find(
      (c) => c.customers === 1 && c.back[0] !== null
    )!
    expect(older.back[0]).toBe(1)
  })

  it('suggests a second-order segment from the store’s own timing, with its size and estimate', () => {
    const orders = [
      // 20 repeat customers who came back after 20 to 39 days.
      ...many('r', 20, (p, i) => [order(p, 300), order(p, 300 - (20 + i))]),
      // 12 one-time buyers inside the window, 3 outside it.
      ...many('due', 12, (p, i) => [order(p, 25 + i)]),
      ...many('early', 3, (p) => [order(p, 2)])
    ]
    const insights = buildInsights(data(orders))!
    const idea = insights.tryIdeas.find((i) => i.key === 'due_second')!
    expect(insights.headline.daysToSecond).toBe(29)
    expect(idea.people).toBe(12)
    expect(idea.why).toContain('between day 24 and day 38')
    expect(idea.value!.amount).toBeGreaterThan(0)
    expect(idea.existing).toBeNull()
  })

  it('names a Klaviyo segment that may already be the idea', () => {
    const orders = many('vip', 30, (p, i) => [order(p, 200, 100 + i * 10)])
    const insights = buildInsights(
      data(orders, {
        segments: [
          {
            id: 'S1',
            name: 'VIP buyers',
            people: 9,
            active: true,
            starred: false
          }
        ]
      })
    )!
    // Fewer than minPeople top spenders: no idea at all.
    expect(insights.tryIdeas.find((i) => i.key === 'vip_quiet')).toBeUndefined()
    const bigger = buildInsights(
      data(
        many('vip', 80, (p, i) => [order(p, 200, 100 + i * 10)]),
        {
          segments: [
            {
              id: 'S1',
              name: 'VIP buyers',
              people: 9,
              active: true,
              starred: false
            }
          ]
        }
      )
    )!
    expect(bigger.tryIdeas.find((i) => i.key === 'vip_quiet')).toMatchObject({
      people: 9,
      existing: 'VIP buyers'
    })
  })

  it('finds clickers who never bought, and long-gone buyers who stopped clicking', () => {
    const orders = many('gone', 8, (p) => [order(p, 500)])
    const clicks = [
      ...Array.from({ length: 6 }, (_, i) => ({
        profile: `lead-${i}`,
        at: ago(3)
      })),
      // One long-gone buyer still clicks: kept out of the suppression.
      { profile: 'gone-0', at: ago(40) }
    ]
    const insights = buildInsights(data(orders, { clicks }))!
    expect(
      insights.tryIdeas.find((i) => i.key === 'clicked_not_bought')!.people
    ).toBe(6)
    const lost = insights.suppressIdeas.find((i) => i.key === 'lost_one_time')!
    expect(lost.people).toBe(7)
    expect(lost.rule).toContain('no Clicked Email since Jun 10, 2026')
  })

  it('leaves out ideas whose data the store does not send', () => {
    const insights = buildInsights(
      data(many('a', 20, (p) => [order(p, 400, 100, ['A'], null)]))
    )!
    expect(insights.discounts).toBeNull()
    const keys = [...insights.tryIdeas, ...insights.suppressIdeas].map(
      (i) => i.key
    )
    expect(keys).not.toContain('full_price')
    expect(keys).not.toContain('code_only')
    expect(keys).not.toContain('clicked_not_bought')
    expect(keys).not.toContain('refunders')
  })

  it('counts frequent refunders and suggests excluding an unengaged Klaviyo segment', () => {
    const refunds = Array.from({ length: minPeople }, (_, i) => [
      { profile: `r-${i}`, at: ago(50) },
      { profile: `r-${i}`, at: ago(20) }
    ]).flat()
    const insights = buildInsights(
      data([order('a', 10)], {
        refunds,
        segments: [
          {
            id: 'U1',
            name: 'Unengaged 180 days',
            people: 900,
            active: true,
            starred: false
          }
        ]
      })
    )!
    expect(
      insights.suppressIdeas.find((i) => i.key === 'refunders')!.people
    ).toBe(minPeople)
    expect(
      insights.suppressIdeas.find((i) => i.key === 'segment_U1')!.people
    ).toBe(900)
  })

  it('finds the most common next product, and who has not bought it yet', () => {
    const orders = [
      ...many('pair', 6, (p) => [
        order(p, 200, 50, ['Socks']),
        order(p, 100, 80, ['Base layer'])
      ]),
      ...many('only', 9, (p) => [order(p, 60, 50, ['Socks'])])
    ]
    const idea = buildInsights(data(orders))!.tryIdeas.find(
      (i) => i.key === 'next_product'
    )!
    expect(idea.name).toBe('Bought Socks, not yet Base layer')
    expect(idea.people).toBe(9)
  })

  it('says how far back a read that stopped early goes', () => {
    const insights = buildInsights(
      data([order('a', 40), order('b', 10)], { ordersComplete: false })
    )!
    expect(insights.window).toMatchObject({
      complete: false,
      from: '2026-10-28',
      days: 40
    })
  })

  it('keeps people out of what it returns', () => {
    const insights = buildInsights(sampleCustomerData(now))!
    expect(JSON.stringify(insights)).not.toMatch(/sample-\d|sample-lead/)
  })

  it('picks a percentile by nearest rank', () => {
    expect(percentile([], 0.5)).toBe(0)
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2)
    expect(percentile([1, 2, 3, 4], 0.75)).toBe(3)
    expect(percentile([1, 2, 3, 4], 1)).toBe(4)
  })
})
