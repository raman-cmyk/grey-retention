import { expect, it, vi } from 'vitest'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
vi.mock('server-only', () => ({}))
import { checkProviderRemoval } from './removal-worker'
import type { RemovalDb, RemovalRow } from './removal-store'

const removal: RemovalRow = {
  tenant_id: 'store',
  actor_id: 'owner',
  card_id: 'klaviyo-fixture',
  kind: 'provider',
  state: 'pending',
  message_id: 'Message',
  provider_campaign_id: 'Campaign',
  started: false,
  cancelled_schedule: true,
  error: null
}

function fixture() {
  const update = vi.fn()
  const query = {
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi
      .fn()
      .mockResolvedValue({ data: { card_id: removal.card_id } })
  }
  const db = {
    from: () => ({ update: update.mockReturnValue(query) })
  } as unknown as RemovalDb
  const revertCampaign = vi.fn()
  const deps = {
    connect: async () => ({ revertCampaign }) as unknown as KlaviyoClient,
    enabled: () => true,
    read: vi.fn()
  }
  return { db, deps, update, revertCampaign }
}

it('refuses to remove an already sent provider campaign', async () => {
  const { db, deps, update, revertCampaign } = fixture()
  deps.read.mockResolvedValue({ status: 'sent', campaignId: 'Campaign' })
  await checkProviderRemoval(db, removal, deps)
  expect(revertCampaign).not.toHaveBeenCalled()
  expect(update).toHaveBeenCalledWith({
    state: 'blocked',
    error: expect.stringMatching(/already sent/)
  })
})

it('records the pullback before writing and waits for a draft readback before removing', async () => {
  const { db, deps, update, revertCampaign } = fixture()
  deps.read.mockResolvedValue({ status: 'scheduled', campaignId: 'Campaign' })
  await checkProviderRemoval(db, removal, deps)
  expect(update).toHaveBeenCalledWith({ started: true })
  expect(revertCampaign).toHaveBeenCalledOnce()
  await checkProviderRemoval(db, { ...removal, started: true }, deps)
  expect(revertCampaign).toHaveBeenCalledOnce()
  deps.read.mockResolvedValue({ status: 'draft', campaignId: 'Campaign' })
  await checkProviderRemoval(db, { ...removal, started: true }, deps)
  expect(update).toHaveBeenLastCalledWith({ state: 'removed', error: null })
})
