// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  HistorySnapshot,
  SentEmail
} from '@/features/onboarding/history/facts'
import { flowReport, sentEmailReport, sentQuery } from './sent-emails'

const email = (id: string, over: Partial<SentEmail> = {}): SentEmail => ({
  id,
  campaignId: `C${id}`,
  name: `Email ${id}`,
  subject: `Subject ${id}`,
  preview: null,
  sentAt: '2026-12-10T15:00:00Z',
  offer: false,
  collecting: false,
  abTest: false,
  strategy: 'static',
  recipients: 1000,
  opens: 400,
  clicks: 20,
  orders: 5,
  revenue: 500,
  revenuePerRecipient: 0.5,
  openRate: 0.4,
  clickRate: 0.02,
  unsubscribeRate: 0.001,
  ...over
})
const history = (
  sent: SentEmail[],
  over: Partial<HistorySnapshot> = {}
): HistorySnapshot =>
  ({
    currency: 'USD',
    timezone: 'America/New_York',
    sendsPerWeek: 2.5,
    usualSendTime: '10:00',
    sent,
    scheduled: [],
    flows: [],
    audiences: [],
    flowsRead: true,
    ...over
  }) as HistorySnapshot
const options = {
  today: '2026-12-29',
  readAt: '2026-12-29T06:00:00Z',
  complete: true
}
type Report = Exclude<ReturnType<typeof sentEmailReport>, { error: string }>
const report = (sent: SentEmail[], query: unknown = {}, over = {}) =>
  sentEmailReport(history(sent), sentQuery.parse(query), {
    ...options,
    ...over
  }) as Report

describe('results of sent emails (GROS-SMART-001)', () => {
  it('compares months in the store’s own days, not in UTC', () => {
    const r = report([
      // Still November 30 in New York.
      email('1', { sentAt: '2026-12-01T03:00:00Z', revenue: 100 }),
      email('2', { sentAt: '2026-12-10T15:00:00Z', revenue: 300 }),
      email('3', { sentAt: '2026-12-11T15:00:00Z', revenue: 50.5 })
    ])
    expect(r.by_month).toEqual([
      expect.objectContaining({ month: '2026-11', emails: 1, revenue: 100 }),
      expect.objectContaining({ month: '2026-12', emails: 2, revenue: 350.5 })
    ])
    expect(r.totals).toMatchObject({
      emails: 3,
      recipients: 3000,
      revenue: 450.5,
      open_rate: '40%',
      click_rate: '2%'
    })
    expect(r.emails[0]).toMatchObject({
      sent: '2026-12-11 10:00',
      open: '/results/campaigns/C3'
    })
  })

  it('marks every month that is not covered whole', () => {
    const partial = (query: unknown, over = {}) =>
      report(
        [
          email('1', { sentAt: '2026-11-10T15:00:00Z' }),
          email('2', { sentAt: '2026-12-10T15:00:00Z' })
        ],
        query,
        over
      )
        .by_month.filter((m) => 'only_part_of_this_month' in m)
        .map((m) => m.month)
    expect(partial({ from: '2026-11-01' })).toEqual(['2026-12'])
    // Asking for the whole month does not make a running month whole.
    expect(partial({ from: '2026-11-01', to: '2026-12-31' })).toEqual([
      '2026-12'
    ])
    expect(partial({ from: '2026-11-05', to: '2026-12-31' })).toEqual([
      '2026-11',
      '2026-12'
    ])
    // January now: December is whole only when Klaviyo was read after it.
    const january = { today: '2027-01-05' }
    expect(
      partial(
        { from: '2026-11-01' },
        { ...january, readAt: '2027-01-04T15:00:00Z' }
      )
    ).toEqual([])
    expect(partial({ from: '2026-11-01' }, january)).toEqual(['2026-12'])
    // A read that stopped early starts at its oldest email.
    expect(
      partial(
        { from: '2026-11-01' },
        { ...january, readAt: '2027-01-04T15:00:00Z', complete: false }
      )
    ).toEqual(['2026-11'])
  })

  it('does not say an email without results went to nobody', () => {
    const r = report([
      email('1', { recipients: null, revenue: null, orders: null })
    ])
    expect(r.totals).toMatchObject({
      emails: 1,
      emails_without_results: 1,
      recipients: null,
      revenue: null
    })
  })

  it('never counts an unread result as zero', () => {
    const none = {
      recipients: null,
      opens: null,
      clicks: null,
      orders: null,
      revenue: null,
      revenuePerRecipient: null,
      openRate: null,
      clickRate: null,
      unsubscribeRate: null
    }
    const r = report([email('1', none)])
    expect(r.totals).toMatchObject({
      emails: 1,
      emails_without_results: 1,
      revenue: null,
      orders: null,
      revenue_per_recipient: null,
      open_rate: null
    })
    const mixed = report([email('1', none), email('2')])
    expect(mixed.totals).toMatchObject({ revenue: 500, open_rate: '40%' })
  })

  it('ranks only finished emails to enough people, best or worst first', () => {
    const sent = [
      email('1', { revenuePerRecipient: 0.2 }),
      email('2', { revenuePerRecipient: 0.9 }),
      email('3', { revenuePerRecipient: 5, recipients: 12 }),
      email('4', { revenuePerRecipient: 4, collecting: true })
    ]
    const titles = (query: unknown) =>
      report(sent, query).emails.map((e) => e.title)
    expect(titles({ sort: 'per_recipient' })).toEqual(['Email 2', 'Email 1'])
    expect(titles({ sort: 'per_recipient', worst: true })).toEqual([
      'Email 1',
      'Email 2'
    ])
    // Newest first still lists everything, and says what is not final.
    expect(
      report(sent).emails.find((e) => e.title === 'Email 4')
    ).toMatchObject({ still_collecting_orders: true })
  })

  it('filters by days, words and offers', () => {
    const sent = [
      email('1', { subject: 'Summer sale ends tonight', offer: true }),
      email('2', { subject: 'Meet the maker' }),
      email('3', { sentAt: '2026-06-10T15:00:00Z', offer: true })
    ]
    expect(report(sent, { search: 'SALE summer' }).totals.emails).toBe(1)
    expect(report(sent, { offer: true }).totals.emails).toBe(1)
    expect(
      report(sent, { from: '2026-06-01', to: '2026-06-30' }).totals.emails
    ).toBe(1)
    expect(report(sent, { search: 'nothing like it' })).toMatchObject({
      totals: { emails: 0, revenue: null },
      emails: []
    })
  })

  it('compares offers with no offers over the same emails', () => {
    const r = report([
      email('1', { offer: true, revenue: 900 }),
      email('2', { revenue: 300 }),
      email('3', { offer: true, collecting: true, revenue: 9000 })
    ])
    expect(r.patterns.offer_or_not).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'speaks of an offer',
          emails: 1,
          revenue_per_recipient: 0.9
        }),
        expect.objectContaining({
          name: 'no offer in the subject',
          revenue_per_recipient: 0.3
        })
      ])
    )
  })

  it('says when older emails can be missing, and refuses a period that ends before it starts', () => {
    expect(
      report([email('1')], { from: '2025-01-01' }, { complete: false }).note
    ).toMatch(/oldest saved email is from 2026-12-10.*stopped early/)
    expect(
      sentEmailReport(
        history([]),
        sentQuery.parse({ from: '2026-12-20', to: '2026-12-01' }),
        options
      )
    ).toHaveProperty('error')
  })
})

describe('flow results', () => {
  const flow = (name: string, revenue90d: number | null) => ({
    id: name,
    name,
    status: 'live',
    trigger: 'List',
    sends90d: 10,
    orders90d: 1,
    revenue90d
  })
  it('lists the best earner first and keeps an unread number unknown', () => {
    const r = flowReport(
      history([], {
        flows: [flow('Winback', null), flow('Welcome', 90), flow('Cart', 400)]
      }),
      options
    )
    expect(r).toMatchObject({
      flows: [
        { name: 'Cart', revenue: 400 },
        { name: 'Welcome' },
        { name: 'Winback', revenue: null }
      ]
    })
  })
  it('says the key cannot read flows instead of showing none', () => {
    expect(
      flowReport(history([], { flowsRead: false }), options)
    ).toHaveProperty('error')
  })
})
