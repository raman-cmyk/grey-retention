import { expect, it } from 'vitest'
import type { SegmentRule } from '@/features/segments/rules'
import { describedSegmentBody } from './described-segment'

const metrics = {
  openedEmail: 'Opn',
  clickedEmail: 'Clk',
  placedOrder: 'Ord',
  viewedProduct: 'Viw'
}
const engaged: SegmentRule = {
  kind: 'engaged',
  action: 'opened_or_clicked',
  withinDays: 90
}
const groups = (
  include: SegmentRule[],
  exclude: SegmentRule[] = [],
  channel: 'email' | 'sms' = 'email'
) =>
  describedSegmentBody({
    channel,
    segment: { name: 'Test', include, exclude },
    metrics,
    timezone: 'America/New_York'
  }).data.attributes.definition.condition_groups.map((g) => g.conditions)

it('starts with who can get email and joins opened or clicked with OR', () => {
  const [consent, open] = groups([engaged])
  expect(consent).toEqual([
    {
      type: 'profile-marketing-consent',
      consent: {
        channel: 'email',
        can_receive_marketing: true,
        consent_status: { subscription: 'any' }
      }
    }
  ])
  expect(open!.map((c) => (c as Record<string, unknown>).metric_id)).toEqual([
    'Opn',
    'Clk'
  ])
})

it('leaves out with the opposite: not opened AND not clicked', () => {
  const left = groups(
    [engaged],
    [
      { ...engaged, withinDays: 30 },
      { kind: 'spent', atLeast: 100, withinDays: null },
      { kind: 'joined', withinDays: 7 },
      { kind: 'country', countries: ['US'] }
    ]
  ).slice(2)
  expect(left).toHaveLength(5)
  expect(left[0]).toMatchObject([
    {
      metric_id: 'Opn',
      measurement_filter: { operator: 'less-than', value: 1 }
    }
  ])
  expect(left[2]).toMatchObject([
    {
      measurement: 'sum',
      measurement_filter: { operator: 'less-than', value: 100 },
      timeframe_filter: { operator: 'alltime' }
    }
  ])
  expect(left[3]).toMatchObject([
    { property: 'created', filter: { operator: 'at-least', quantity: 7 } }
  ])
  expect(left[4]).toMatchObject([
    { filter: { operator: 'not-in', value: ['United States', 'US'] } }
  ])
})

it('filters products by name and fixed days by the store’s midnight', () => {
  const [, , product, days] = groups([
    engaged,
    { kind: 'bought_product', products: ['Clay Mask'], withinDays: null },
    { kind: 'purchased_between', from: '2026-12-20', to: '2026-12-27' }
  ])
  expect(product).toMatchObject([
    {
      metric_filters: [
        {
          property: 'Items',
          filter: { operator: 'contains-any', value: ['Clay Mask'] }
        }
      ]
    }
  ])
  expect(days).toMatchObject([
    {
      timeframe_filter: {
        operator: 'between-static',
        start: '2026-12-20T05:00:00.000Z',
        end: '2026-12-28T05:00:00.000Z'
      }
    }
  ])
})

it('takes every order since a day when no last day is given', () => {
  const [, since] = groups([
    { kind: 'purchased_between', from: '2026-12-20', to: null }
  ])
  expect(since).toMatchObject([
    {
      measurement_filter: { operator: 'greater-than-or-equal', value: 1 },
      timeframe_filter: {
        type: 'date',
        operator: 'after',
        date: '2026-12-20T05:00:00.000Z'
      }
    }
  ])
})

it('takes buyers as they are, anyone else only when engaged', () => {
  const bought: SegmentRule = {
    kind: 'purchased',
    atLeast: 1,
    withinDays: null
  }
  const viewed: SegmentRule = { kind: 'viewed', withinDays: 30 }
  expect(groups([bought])).toHaveLength(2)
  expect(() => groups([viewed])).toThrow()
  expect(() => groups([viewed, { ...engaged, withinDays: 365 }])).toThrow()
  expect(groups([viewed], [], 'sms')[0]).toMatchObject([
    {
      consent: {
        channel: 'sms',
        consent_status: { subscription: 'subscribed' }
      }
    }
  ])
})
