// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }))
vi.mock('./move-store', async (original) => ({
  ...(await original<typeof import('./move-store')>()),
  moveRpc: () => m.rpc
}))
vi.mock('@/features/gros/work-worker', () => ({
  draftCreationEnabled: () => true
}))
vi.mock('@/features/klaviyo-push/live', () => ({ liveSource: vi.fn() }))
vi.mock('@/lib/providers/klaviyo/drafts', () => ({ readDraft: m.read }))
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import type { MoveDb } from './move-store'
import { runCampaignMove } from './move-worker'

const id = '00000000-0000-4000-8000-000000000001'
const from = '2099-04-03T10:00:00Z',
  to = '2099-04-07T10:00:00Z'
let row: Record<string, unknown>
let remote: Record<string, unknown> | null
const client = { revertCampaign: vi.fn(), scheduleMessage: vi.fn() }
const run = (enabled = true) =>
  runCampaignMove({} as MoveDb, id, {
    connect: (async () => client) as never,
    enabled: () => enabled,
    now: () => Date.parse('2099-04-01T00:00:00Z')
  })
beforeEach(() => {
  vi.clearAllMocks()
  row = {
    id,
    tenant_id: id,
    actor_id: id,
    card_id: 'klaviyo-M01',
    kind: 'provider',
    state: 'reverting',
    day: '2099-04-07',
    to_at: to,
    from_at: from,
    campaign_id: 'C01',
    message_id: 'M01',
    started: false,
    checks: 0,
    error: null,
    lease_token: id,
    available_at: from,
    updated_at: from
  }
  remote = { campaignId: 'C01', status: 'scheduled', sendTime: from }
  m.read.mockImplementation(async () => remote)
  // The saved row changes like the database does it.
  m.rpc.mockImplementation(
    async (name: string, args: { patch?: Record<string, unknown> }) => {
      if (name === 'claim_campaign_move')
        return {
          data: ['reverting', 'scheduling'].includes(row.state as string)
            ? { ...row }
            : null,
          error: null
        }
      for (const [k, v] of Object.entries(args.patch!)) if (k in row) row[k] = v
      if ('reverted' in args.patch!) row.reverted = args.patch!.reverted
      return { data: null, error: null }
    }
  )
  client.revertCampaign.mockImplementation(async () => {
    remote = { ...remote, status: 'draft', sendTime: null }
  })
  client.scheduleMessage.mockImplementation(async (_: string, at: string) => {
    remote = { ...remote, status: 'scheduled', sendTime: at }
  })
})

describe('moving a scheduled campaign in Klaviyo', () => {
  it('goes back to draft, takes the new time, and is confirmed by a read', async () => {
    await run()
    expect(row).toMatchObject({ state: 'reverting', started: true })
    await run()
    expect(client.scheduleMessage).toHaveBeenCalledWith('M01', to)
    expect(row.state).toBe('scheduling')
    await run()
    expect(row.state).toBe('moved')
    expect(await run()).toBe(false)
    expect(client.revertCampaign).toHaveBeenCalledTimes(1)
    expect(client.scheduleMessage).toHaveBeenCalledTimes(1)
  })
  it('saves the intent before each request', async () => {
    client.revertCampaign.mockImplementation(async () => {
      expect(row.started).toBe(true)
      remote = { ...remote, status: 'draft', sendTime: null }
    })
    client.scheduleMessage.mockImplementation(async () => {
      expect(row.state).toBe('scheduling')
    })
    await run()
    await run()
    expect(client.scheduleMessage).toHaveBeenCalled()
  })
  it('only reads after a lost answer, and never schedules twice', async () => {
    await run()
    client.scheduleMessage.mockRejectedValue(new Error('socket closed'))
    await run()
    for (let i = 0; i < 12; i++) await run()
    expect(client.scheduleMessage).toHaveBeenCalledTimes(1)
    expect(row).toMatchObject({
      state: 'unknown',
      error: expect.stringContaining('Check this campaign in Klaviyo')
    })
  })
  it('says it is a draft when Klaviyo refuses the new time', async () => {
    await run()
    client.scheduleMessage.mockRejectedValue(
      new KlaviyoError('rejected', { endpoint: 'x' })
    )
    await run()
    expect(row).toMatchObject({ state: 'stopped', reverted: true })
    expect(row.error).toContain('it will not send')
  })
  it('asks once more after a rate limit', async () => {
    await run()
    client.scheduleMessage.mockRejectedValueOnce(
      new KlaviyoError('rate_limited', {
        endpoint: 'x',
        retryAfterSeconds: 9
      })
    )
    await run()
    expect(row.state).toBe('reverting')
    await run()
    await run()
    expect(row.state).toBe('moved')
    expect(client.revertCampaign).toHaveBeenCalledTimes(1)
  })
  it('keeps the old day when Klaviyo never answered', async () => {
    m.read.mockRejectedValue(new Error('no network'))
    for (let i = 0; i < 9; i++) await run()
    expect(row).toMatchObject({ state: 'stopped', reverted: false })
    expect(client.revertCampaign).not.toHaveBeenCalled()
  })
  it('keeps the old day when the first request was lost', async () => {
    client.revertCampaign.mockRejectedValue(new Error('socket closed'))
    for (let i = 0; i < 10; i++) await run()
    expect(client.revertCampaign).toHaveBeenCalledTimes(1)
    expect(row).toMatchObject({ state: 'stopped', reverted: false })
  })
  it.each([
    ['changes are switched off', () => undefined, false],
    [
      'somebody changed its time in Klaviyo',
      () => (remote = { ...remote, sendTime: '2099-04-05T10:00:00Z' }),
      true
    ],
    ['it is sending', () => (remote = { ...remote, status: 'sending' }), true]
  ])('leaves it as it is when %s', async (_, change, enabled) => {
    change()
    await run(enabled)
    expect(row).toMatchObject({ state: 'stopped', reverted: false })
    expect(client.revertCampaign).not.toHaveBeenCalled()
  })
})
