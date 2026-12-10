import { describe, expect, it } from 'vitest'
import type { ResultLine } from '@/features/klaviyo/results/read-model'
import { automationBrief, campaignPerformance } from './dashboard-model'
const now = new Date('2026-12-08T12:00:00Z')
const row = (over: Partial<ResultLine> = {}): ResultLine => ({
  buildId: 'real',
  subject: 'The winter edit',
  plannedDay: '2026-12-01',
  emailType: 'product',
  status: 'sent',
  statusText: 'Sent',
  edited: false,
  scheduledFor: null,
  sendStrategy: null,
  sentAt: '2026-12-01T10:00:00Z',
  final: true,
  complete: true,
  sample: false,
  ab: null,
  topSection: null,
  totals: {
    recipients: 1000,
    opens: 500,
    clicks: 30,
    orders: 4,
    revenue: 120.25,
    openRate: 0.5,
    clickRate: 0.03
  },
  ...over
})
describe('Home campaign performance', () => {
  it('excludes samples, unsent rows, future sends and sends outside the window', () => {
    const p = campaignPerformance(
      [
        row(),
        row({ sample: true }),
        row({ status: 'scheduled' }),
        row({ sentAt: '2026-12-09T10:00:00Z' }),
        row({ sentAt: '2026-10-01T10:00:00Z' }),
        row({ sentAt: null }),
        row({ sentAt: 'invalid' })
      ],
      now
    )
    expect(p).toMatchObject({
      campaigns: 1,
      measured: 1,
      revenue: 120.25,
      recipients: 1000,
      clicks: 30,
      orders: 4
    })
    expect(p.recent.map((e) => e.id)).toEqual(['real'])
  })
  it('keeps unknown order/revenue values unknown and reports partial coverage', () => {
    const p = campaignPerformance(
      [
        row(),
        row({ buildId: 'unread', totals: null, complete: false }),
        row({
          buildId: 'no-orders',
          complete: false,
          totals: { ...row().totals!, revenue: null, orders: null }
        })
      ],
      now
    )
    expect(p).toMatchObject({
      campaigns: 3,
      measured: 2,
      revenueCampaigns: 1,
      orderCampaigns: 1,
      revenue: 120.25,
      orders: 4,
      complete: false
    })
    expect(p.recent.find((e) => e.id === 'unread')?.clicks).toBeNull()
    const noData = campaignPerformance([row({ totals: null })], now)
    expect(noData).toMatchObject({
      campaigns: 1,
      revenue: null,
      recipients: null,
      orders: null,
      complete: false
    })
  })
  it('preserves reported zero and exact time boundaries', () => {
    const p = campaignPerformance(
      [
        row({
          sentAt: '2026-11-08T12:00:00Z',
          totals: { ...row().totals!, revenue: 0, orders: 0 }
        })
      ],
      now
    )
    expect(p).toMatchObject({ campaigns: 1, revenue: 0, orders: 0 })
    expect(campaignPerformance([], now)).toMatchObject({
      campaigns: 0,
      revenue: null,
      clicks: null
    })
  })
  it('sorts recent genuine campaigns by their actual send time', () => {
    const p = campaignPerformance(
      [row(), row({ buildId: 'latest', sentAt: now.toISOString() })],
      now
    )
    expect(p.recent.map((e) => e.id)).toEqual(['latest', 'real'])
  })
})
it('uses the whole source automatically and records the sending preference without activation', () => {
  const brand = {
    id: 'brand',
    name: 'Test brand',
    domain: 'test.example',
    emails: [
      { id: 'first', subject: 'First look', at: '', angle: 'launch' as const },
      { id: 'second', subject: 'Offer', at: '', angle: 'sale' as const }
    ]
  }
  const auto = automationBrief(brand, 'auto')
  expect(auto).toContain('First look')
  expect(auto).toContain('Offer')
  expect(auto).toContain('Auto-send')
  expect(auto).toContain('separately activated')
  expect(auto).toContain('Do not send campaigns or enable ongoing delivery')
  const review = automationBrief(brand, 'review')
  expect(review).toContain('Review first')
  expect(review).toContain('every generated campaign for my approval')
})

it('bounds large collected references without losing mode or activation instructions', () => {
  const brief = automationBrief(
    {
      id: 'brand',
      name: 'Long name'.repeat(500),
      domain: 'domain'.repeat(500),
      emails: Array.from({ length: 30 }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        subject: '"Long\\subject"'.repeat(200),
        at: '',
        angle: null
      }))
    },
    'auto'
  )
  expect(brief.length).toBeLessThanOrEqual(5000)
  expect(brief).toContain('[reference 00000000-0000-4000-8000-000000000000]')
  expect(brief).toContain('Sending preference: Auto-send')
  expect(brief).toContain('Do not send campaigns or enable ongoing delivery')
})
