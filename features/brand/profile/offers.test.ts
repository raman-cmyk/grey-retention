// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { brandOfferInventory } from './offers'
import type { StoredHistory } from '@/features/brand/onboarding/history/read'
import type { SentEmail } from '@/features/brand/onboarding/history/facts'

const now = Date.parse('2026-12-10T00:00:00Z')
const email = (
  id: string,
  subject: string,
  extra: Partial<SentEmail> = {}
): SentEmail => ({
  id,
  campaignId: id,
  name: null,
  subject,
  preview: null,
  sentAt: '2026-12-01T00:00:00Z',
  collecting: false,
  abTest: false,
  strategy: 'static',
  offer: true,
  recipients: 1000,
  opens: 300,
  clicks: 50,
  orders: 10,
  revenue: 500,
  revenuePerRecipient: 0.5,
  openRate: 0.3,
  clickRate: 0.05,
  unsubscribeRate: 0.001,
  ...extra
})
const history = (sent: SentEmail[]): StoredHistory => ({
  state: 'ready',
  live: true,
  reason: null,
  complete: true,
  readAt: '2026-12-09T00:00:00Z',
  history: {
    currency: 'USD',
    timezone: 'UTC',
    sendsPerWeek: 3,
    usualSendTime: '10:00',
    sent,
    scheduled: [],
    flows: [],
    audiences: [],
    flowsRead: true,
    window: { sentDays: 365, sentCap: 300, flowDays: 90 },
    parts: {
      sent: true,
      scheduled: true,
      audiences: true,
      campaignReport: true,
      flows: true,
      flowReport: true,
      lists: true,
      segments: true
    }
  }
})

describe('brand offer performance', () => {
  it('keeps an immature saved report ineligible after the campaign ages', () => {
    const h = history([email('Pending', '20% off', { collecting: true })])
    h.readAt = '2026-12-02T00:00:00Z'
    const view = brandOfferInventory([], h, now)
    expect(view.offers[0]!.results).toBeNull()
    expect(view.leading).toBeNull()
  })
  it('compares weighted revenue per recipient, and requires repeated sends for two offers', () => {
    const sent = Array.from({ length: 3 }, (_, i) =>
      email(`A${i}`, '20% off', {
        revenue: 1000,
        recipients: i === 0 ? 2000 : 1000
      })
    ).concat(
      Array.from({ length: 3 }, (_, i) =>
        email(`B${i}`, '$10 off', { revenue: 200 })
      )
    )
    const view = brandOfferInventory([], history(sent), now)
    expect(view.offers[0]!.results).toMatchObject({
      campaigns: 3,
      recipients: 4000,
      revenue: 3000,
      rpr: 0.75,
      orders: 30
    })
    expect(view.leading).toBe(view.offers[0]!.key)
    expect(
      brandOfferInventory([], history(sent.slice(0, 3)), now).leading
    ).toBeNull()
  })
  it('excludes combined offers, A/B tests, small, recent, old, future and unknown-result sends', () => {
    const sent = [
      email('Mix', '20% off and free shipping'),
      email('AB', '20% off', { abTest: true }),
      email('Small', '20% off', { recipients: 99 }),
      email('New', '20% off', { sentAt: '2026-12-09T00:00:00Z' }),
      email('Unknown', '20% off', { revenue: null }),
      email('Old', '30% off', { sentAt: '2026-01-01T00:00:00Z' }),
      email('Future', '40% off', { sentAt: '2026-12-11T00:00:00Z' })
    ]
    const view = brandOfferInventory([], history(sent), now)
    expect(view.offers).toHaveLength(2)
    expect(view.offers.every((o) => o.results === null)).toBe(true)
    expect(view.offers.find((o) => o.kind === 'percent')!.combined).toBe(1)
    expect(view.leading).toBeNull()
  })
  it('retains source terms, ignores no-shipping findings, and matches body-only offers to exact messages', () => {
    const findings = [
      {
        source: 'site',
        topic: 'free_shipping',
        statement: 'No free shipping',
        value: { kind: 'never' }
      },
      {
        source: 'site',
        topic: 'promotion',
        statement: 'Free gift over $80.',
        evidence: {
          url: 'https://store.example/gifts',
          quote: 'Free gift over $80.'
        }
      },
      {
        source: 'klaviyo_history',
        topic: 'promotion',
        statement: 'Free gift over $80.',
        evidence: { ref: 'klaviyo:campaign:M1' }
      }
    ]
    const view = brandOfferInventory(
      findings,
      history([email('M1', 'A surprise for you')]),
      now
    )
    expect(view.offers).toHaveLength(1)
    expect(view.offers[0]).toMatchObject({
      campaigns: 1,
      results: { revenue: 500 },
      sources: expect.arrayContaining([
        expect.objectContaining({
          source: 'site',
          url: 'https://store.example/gifts'
        })
      ])
    })
  })
  it('deduplicates campaigns, preserves unknown orders and reports partial coverage', () => {
    const h = history([
      email('M1', '20% off', { orders: null }),
      email('M1', '20% off')
    ])
    h.complete = false
    const view = brandOfferInventory([], h, now)
    expect(view.offers[0]!.results).toMatchObject({
      campaigns: 1,
      orders: null
    })
    expect(view.historyPartial).toBe(true)
  })
})
