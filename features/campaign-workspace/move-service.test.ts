// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  mode: vi.fn(),
  read: vi.fn(),
  parts: vi.fn(),
  window: vi.fn()
}))
vi.mock('./move-store', () => ({ moveRpc: () => m.rpc }))
vi.mock('./delivery-store', () => ({
  campaignMode: m.mode,
  deliveryDb: vi.fn(),
  deliveryJobSchema: {}
}))
vi.mock('./delivery-preflight', () => ({ buildDeliveryPreflight: vi.fn() }))
vi.mock('@/features/gros/work-worker', () => ({
  draftCreationEnabled: () => true
}))
vi.mock('@/features/klaviyo-push/live', () => ({ liveSource: vi.fn() }))
vi.mock('@/features/email-replica/campaign-checks', () => ({
  checkCampaignContent: vi.fn(),
  checkSendWindow: m.window
}))
vi.mock('@/features/email-replica/campaign-store', () => ({
  campaignRpc: vi.fn(),
  ownReferenceCampaign: vi.fn()
}))
vi.mock('@/lib/providers/klaviyo/drafts', () => ({
  readDraft: m.read,
  campaignParts: m.parts
}))
import type { ClientRequestContext } from '@/features/auth/domain/types'
import type { CampaignCard } from './contracts'
import type { DeliveryDb } from './delivery-store'
import { moveCampaign } from './move-service'

const id = '00000000-0000-4000-8000-000000000001'
const ctx = {
  kind: 'client',
  tenantId: id,
  userId: id,
  tenantRole: 'owner',
  timezone: 'UTC'
} as ClientRequestContext
const db = {} as DeliveryDb
let card: CampaignCard | undefined
const run = (
  patch: object = {},
  context = ctx,
  options: { enabled?: () => boolean } = {}
) =>
  moveCampaign(
    { id: 'klaviyo-M01', from: '2099-04-03', date: '2099-04-07', ...patch },
    context,
    db,
    db,
    {
      card: async () => card,
      today: '2099-04-01',
      connect: (async () => ({})) as never,
      ...options
    }
  )
beforeEach(() => {
  vi.clearAllMocks()
  card = {
    id: 'klaviyo-M01',
    title: 'Launch',
    channel: 'email_design',
    state: 'scheduled',
    date: '2099-04-03',
    time: '10:00',
    subject: null,
    html: null,
    text: null,
    href: '/',
    klaviyoMessageId: 'M01',
    move: { kind: 'provider', live: true }
  }
  m.mode.mockResolvedValue({ mode: 'manual', revision: 1 })
  m.read.mockResolvedValue({
    campaignId: 'C01',
    status: 'scheduled',
    sendTime: '2099-04-03T10:00:00Z',
    sendStrategy: 'static'
  })
  m.parts.mockResolvedValue({ messageIds: ['M01'] })
  m.window.mockResolvedValue(undefined)
  m.rpc.mockResolvedValue({ data: 'move-1', error: null })
})

describe('moving a campaign to another day', () => {
  it('keeps the time of day of a draft and never opens Klaviyo', async () => {
    card = {
      ...card!,
      id,
      state: 'ready',
      move: { kind: 'build', live: false }
    }
    expect(await run({ id })).toEqual({ state: 'placed' })
    expect(m.rpc).toHaveBeenCalledWith(
      'place_campaign',
      expect.objectContaining({
        new_day: '2099-04-07',
        instant: expect.stringMatching(/^2099-04-07T10:00/)
      })
    )
    expect(m.read).not.toHaveBeenCalled()
  })
  it('needs his yes for a scheduled one, then starts the move', async () => {
    expect(await run()).toEqual({ state: 'confirm' })
    expect(m.rpc).not.toHaveBeenCalled()
    expect(await run({ confirmed: true })).toEqual({
      state: 'moving',
      move: 'move-1'
    })
    expect(m.window).toHaveBeenCalledOnce()
    expect(m.rpc).toHaveBeenCalledWith(
      'begin_campaign_move',
      expect.objectContaining({
        remote_campaign: 'C01',
        remote_message: 'M01',
        from_time: '2099-04-03T10:00:00Z'
      })
    )
  })
  it('keeps the time that Klaviyo has now, not an older read', async () => {
    m.read.mockResolvedValue({
      campaignId: 'C01',
      status: 'scheduled',
      sendTime: '2099-04-03T18:00:00Z',
      sendStrategy: 'static'
    })
    await run({ confirmed: true })
    expect(m.rpc).toHaveBeenCalledWith(
      'begin_campaign_move',
      expect.objectContaining({
        to_time: expect.stringMatching(/^2099-04-07T18:00/)
      })
    )
  })
  it('refuses staff, past days, the same day and sent campaigns', async () => {
    await expect(
      run({}, { ...ctx, tenantRole: 'staff' } as ClientRequestContext)
    ).rejects.toThrow('owner')
    await expect(run({ date: '2099-03-30' })).rejects.toThrow('later day')
    await expect(run({ date: '2099-04-03' })).rejects.toThrow('already')
    card = { ...card!, state: 'sent', move: undefined }
    await expect(run({ confirmed: true })).rejects.toThrow('already sent')
    card = undefined
    await expect(run()).rejects.toThrow('changed')
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('changes nothing when a check for the new day fails', async () => {
    const yes = { confirmed: true }
    await expect(run(yes, ctx, { enabled: () => false })).rejects.toThrow(
      'switched off'
    )
    m.window.mockRejectedValueOnce(new Error('Weekly limit reached.'))
    await expect(run(yes)).rejects.toThrow('Weekly limit')
    m.parts.mockResolvedValueOnce({ messageIds: ['M01', 'M02'] })
    await expect(run(yes)).rejects.toThrow('more than one message')
    m.read.mockResolvedValueOnce({
      campaignId: 'C01',
      status: 'scheduled',
      sendTime: '2099-04-03T10:00:00Z',
      sendStrategy: 'smart_send_time'
    })
    await expect(run(yes)).rejects.toThrow('different time per person')
    m.mode.mockResolvedValueOnce({ mode: 'paused', revision: 1 })
    await expect(run(yes)).rejects.toThrow('stopped')
    expect(m.rpc).not.toHaveBeenCalled()
  })
})
