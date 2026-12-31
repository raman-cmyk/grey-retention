import { expect, it, vi } from 'vitest'
import { pastWinners } from './month-service'

vi.mock('server-only', () => ({}))
type Sent = Parameters<typeof pastWinners>[0]['sent'][number]
const now = Date.parse('2027-01-01T00:00:00Z')
const email = (id: string, more: Partial<Sent>) =>
  ({
    id,
    campaignId: id,
    name: id,
    subject: null,
    sentAt: '2026-12-01T10:00:00Z',
    strategy: 'static',
    orders: 0,
    revenue: 0,
    clickRate: 0,
    recipients: 5000,
    ...more
  }) as Sent
const winners = (sent: Sent[]) =>
  pastWinners({ sent, currency: 'USD', timezone: 'UTC' }, now).map((w) => w.id)

it('always shows the best sellers: the last 90 days first, then older ones', () => {
  expect(
    winners([
      email('old best', {
        orders: 90,
        revenue: 9000,
        sentAt: '2026-04-01T10:00:00Z'
      }),
      email('small', { orders: 2, revenue: 80 }),
      email('good', { orders: 9, revenue: 700 }),
      email('nothing', {}),
      email('future', { orders: 9, sentAt: '2027-02-01T10:00:00Z' })
    ])
  ).toEqual(['good', 'small', 'old best'])
})
it('counts a test of one campaign once and shows four at most', () => {
  const sold = (id: string, campaignId = id) =>
    email(id, { campaignId, orders: 1, revenue: 10 })
  expect(winners([sold('a', 'x'), sold('b', 'x')])).toEqual(['a'])
  expect(winners(['a', 'b', 'c', 'd', 'e'].map((x) => sold(x)))).toHaveLength(4)
})
it('uses clicks when no email sold, never of a tiny send', () => {
  expect(
    winners([
      email('tiny', { clickRate: 0.9, recipients: 5 }),
      email('clicked', { clickRate: 0.04 })
    ])
  ).toEqual(['clicked'])
})
