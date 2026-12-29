// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  client: vi.fn(),
  messages: vi.fn(),
  audiences: vi.fn(),
  mirror: vi.fn(),
  history: vi.fn()
}))
vi.mock('@/features/klaviyo-push/live', () => ({
  liveSource: () => ({ client: m.client })
}))
vi.mock('@/lib/providers/klaviyo/history', async (original) => ({
  ...(await original<typeof import('@/lib/providers/klaviyo/history')>()),
  readCampaignMessages: m.messages,
  readAudiences: m.audiences
}))
vi.mock('@/features/klaviyo-mirror/read', () => ({
  readMirrorCampaigns: m.mirror
}))
vi.mock('@/features/onboarding/history/read', async (original) => ({
  ...(await original<typeof import('@/features/onboarding/history/read')>()),
  readKlaviyoHistory: m.history
}))
import { checkSendWindow } from './campaign-checks'
import type { CampaignDb } from './campaign-store'

const client = { fake: true }
const whole = (records: unknown[] = []) => ({
  records,
  complete: true,
  skipped: 0
})
const message = (id: string, sendAt: string | null, extra = {}) => ({
  id,
  sendAt,
  strategy: 'static',
  channel: 'email',
  archived: false,
  ...extra
})
let sent: unknown
let scheduled: unknown
/** The send: Wed 30 Dec 2026, 10:00 in New York. */
const check = (own?: string) =>
  checkSendWindow(
    {} as CampaignDb,
    'tenant',
    'America/New_York',
    '2026-12-30T15:00:00.000Z',
    'SEG90',
    own
  )
const week = [
  message('a', '2026-12-25T22:11:00Z'),
  message('b', '2026-12-26T22:11:00Z')
]

beforeEach(() => {
  vi.clearAllMocks()
  sent = whole(week)
  scheduled = whole()
  m.client.mockResolvedValue(client)
  m.messages.mockImplementation(async (_c: unknown, status: string) =>
    status === 'sent' ? sent : scheduled
  )
  m.audiences.mockResolvedValue(
    whole([{ id: 'SEG90', name: 'G | Engaged 90 Days' }])
  )
  m.mirror.mockResolvedValue([])
  // Read long ago and cut short: as HeavenTallow-size stores have it.
  m.history.mockResolvedValue({
    live: true,
    complete: false,
    readAt: '2026-01-01T00:00:00Z',
    history: { audiences: [], sendsPerWeek: 3.9 }
  })
})

describe('checkSendWindow (SEND-CHECK-001)', () => {
  it('lets a send through when the saved history is old and incomplete', async () => {
    await expect(check()).resolves.toBe(client)
  })
  it('stops at the weekly limit, counting each message once', async () => {
    m.mirror.mockResolvedValue([
      // The same message as the live answer's, and one Klaviyo's answer
      // leaves out because it was made long ago.
      {
        message_id: 'a',
        send_at: '2026-12-25T22:11:00Z',
        strategy: 'static',
        channel: 'email'
      },
      {
        message_id: 'old',
        send_at: '2026-12-24T22:11:00Z',
        strategy: 'static',
        channel: 'email'
      }
    ])
    await expect(check()).resolves.toBe(client)
    scheduled = whole([message('c', '2026-12-29T15:00:00Z')])
    await expect(check()).rejects.toThrow(
      'already has 4 campaigns and your limit is 4'
    )
  })
  it('counts neither texts, archived plans, its own draft nor days outside the week', async () => {
    m.history.mockResolvedValue({
      live: true,
      history: { audiences: [], sendsPerWeek: 3 }
    })
    sent = whole([
      ...week,
      message('sms', '2026-12-27T15:00:00Z', { channel: 'sms' }),
      // 23 Dec at 22:00 in New York, 24 Dec in UTC.
      message('before', '2026-12-24T03:00:00Z')
    ])
    scheduled = whole([
      message('gone', '2026-12-28T15:00:00Z', { archived: true }),
      message('own', '2026-12-30T15:00:00Z'),
      message('later', '2026-12-31T15:00:00Z')
    ])
    await expect(check('own')).resolves.toBe(client)
  })
  it('counts a send whose channel is not known', async () => {
    m.history.mockResolvedValue({
      live: true,
      history: { audiences: [], sendsPerWeek: 3 }
    })
    sent = whole([
      ...week,
      message('x', '2026-12-27T15:00:00Z', { channel: null })
    ])
    await expect(check()).rejects.toThrow('your limit is 3')
  })
  it('refuses an occupied day, and a scheduled campaign with no known time', async () => {
    scheduled = whole([message('c', '2026-12-30T20:00:00Z')])
    await expect(check()).rejects.toThrow('already sends on that date')
    scheduled = whole([message('c', null)])
    await expect(check()).rejects.toThrow('already sends on that date')
  })
  it('refuses, and says which part, when Klaviyo answers in part', async () => {
    const part = { records: [], complete: false, skipped: 0 }
    scheduled = part
    await expect(check()).rejects.toThrow('all your scheduled campaigns')
    scheduled = whole()
    sent = { records: [], complete: true, skipped: 1 }
    await expect(check()).rejects.toThrow('all your recent campaigns')
    sent = whole()
    m.audiences.mockResolvedValue(part)
    await expect(check()).rejects.toThrow('all your segments')
  })
  it('sends to a segment he described for email, never to one for SMS', async () => {
    const saved = (made: string) => ({
      live: true,
      history: { audiences: [{ id: 'SEG90', made }], sendsPerWeek: 3 }
    })
    m.audiences.mockResolvedValue(
      whole([{ id: 'SEG90', name: 'Christmas buyers' }])
    )
    m.history.mockResolvedValue(saved('email'))
    await expect(check()).resolves.toBe(client)
    m.history.mockResolvedValue(saved('sms'))
    await expect(check()).rejects.toThrow('Engaged 90 or 180 day')
  })
  it('refuses without real past campaigns, a safe segment or a connection', async () => {
    m.history.mockResolvedValue(null)
    await expect(check()).rejects.toThrow('has not read your past campaigns')
    m.history.mockResolvedValue({
      live: false,
      history: { audiences: [], sendsPerWeek: 3 }
    })
    await expect(check()).rejects.toThrow('has not read your past campaigns')
    m.history.mockResolvedValue({
      live: true,
      history: { audiences: [], sendsPerWeek: 3 }
    })
    m.audiences.mockResolvedValue(whole([{ id: 'SEG90', name: 'Everyone' }]))
    await expect(check()).rejects.toThrow('Engaged 90 or 180 day')
    m.client.mockResolvedValue(null)
    await expect(check()).rejects.toThrow('Reconnect Klaviyo')
  })
})
