// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { checkKlaviyoDeletions } from './removal-check'
import type { RemovalDb } from './removal-store'

const card = '00000000-0000-4000-8000-000000000001'
const rows: Record<string, unknown[]> = {}
const rpc = vi.fn()
const db = {
  from: (table: string) => {
    const query: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'in', 'is', 'order', 'limit'])
      query[method] = () => query
    query.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve)
    return query
  },
  rpc
} as unknown as RemovalDb

const refused = (status: number) =>
  new KlaviyoError('rejected', { endpoint: '/api/campaign-messages/', status })
const message = (status: string) => ({
  data: {
    type: 'campaign-message',
    id: 'M01',
    attributes: { definition: { status } },
    relationships: {
      campaign: { data: { id: 'C01' } },
      'campaign-variations': { data: [{ id: 'V01' }] }
    }
  },
  included: [
    { type: 'campaign', id: 'C01', attributes: { definition: {} } },
    {
      type: 'campaign-variation',
      id: 'V01',
      attributes: { definition: { name: null, details: null } }
    }
  ]
})
function klaviyo(
  messageAnswer: unknown,
  campaignAnswer: unknown = refused(404)
) {
  const get = vi.fn(async (path: string) => {
    const found = path.startsWith('/api/campaign-messages/')
      ? messageAnswer
      : campaignAnswer
    if (found instanceof Error) throw found
    return found
  })
  return { get } as unknown as KlaviyoClient & { get: typeof get }
}

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: true, error: null })
  rows.campaign_list_removals = []
  rows.build_delivery_jobs = []
  rows.reference_campaigns = [
    {
      id: card,
      send_at: '2099-01-01T15:00:00Z',
      checkpoint: { delivery: { campaignId: 'C01', messageId: 'M01' } }
    }
  ]
})
const asked = () => {
  rows.campaign_list_removals = [
    {
      card_id: card,
      state: 'blocked',
      kind: 'reference',
      provider_campaign_id: 'C01',
      message_id: null
    }
  ]
}
const settled = (gone: boolean) => ({
  p_tenant: 'store',
  p_card: card,
  p_kind: 'reference',
  p_campaign: 'C01',
  p_gone: gone
})

it('deletes a scheduled campaign here once Klaviyo says it does not exist', async () => {
  expect(await checkKlaviyoDeletions(db, klaviyo(refused(404)), 'store')).toBe(
    1
  )
  expect(rpc).toHaveBeenCalledWith('settle_klaviyo_removal', settled(true))
})

it.each([
  ['a timeout', new KlaviyoError('unavailable', { endpoint: 'x' })],
  [
    'a refused key',
    new KlaviyoError('bad_key', { endpoint: 'x', status: 401 })
  ],
  [
    'a missing permission',
    new KlaviyoError('missing_scope', { endpoint: 'x', status: 403 })
  ]
])('never takes %s for a deletion', async (_, error) => {
  await expect(
    checkKlaviyoDeletions(db, klaviyo(error), 'store')
  ).rejects.toThrow()
  await expect(
    checkKlaviyoDeletions(db, klaviyo(refused(404), error), 'store')
  ).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
})

it('keeps a campaign whose message is gone while the campaign is still there', async () => {
  expect(
    await checkKlaviyoDeletions(db, klaviyo(refused(404), {}), 'store')
  ).toBe(0)
  expect(rpc).not.toHaveBeenCalled()
})

it('finishes a delete the owner asked for once Klaviyo has a draft', async () => {
  asked()
  await checkKlaviyoDeletions(db, klaviyo(message('draft')), 'store', { card })
  expect(rpc).toHaveBeenCalledWith('settle_klaviyo_removal', settled(false))
})

it('keeps a delete waiting while Klaviyo would still send it', async () => {
  asked()
  await checkKlaviyoDeletions(db, klaviyo(message('scheduled')), 'store')
  expect(rpc).not.toHaveBeenCalled()
})

it('leaves a draft the owner did not ask to delete', async () => {
  await checkKlaviyoDeletions(db, klaviyo(message('draft')), 'store')
  expect(rpc).not.toHaveBeenCalled()
})

it('does not ask about a campaign the pull just listed', async () => {
  const client = klaviyo(refused(404))
  await checkKlaviyoDeletions(db, client, 'store', {
    listed: new Map([['M01', 'scheduled']])
  })
  expect(client.get).not.toHaveBeenCalled()
})

it('skips a campaign Klaviyo answers oddly about, and checks the rest', async () => {
  rows.build_delivery_jobs = [
    {
      build_id: 'build',
      campaign_id: 'C02',
      message_id: 'M02',
      state: 'scheduled',
      intent: 'schedule',
      send_at: '2099-01-02T15:00:00Z'
    }
  ]
  const get = vi.fn(async (path: string) => {
    throw refused(path.includes('/M01') ? 400 : 404)
  })
  expect(
    await checkKlaviyoDeletions(
      db,
      { get } as unknown as KlaviyoClient,
      'store'
    )
  ).toBe(1)
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    'settle_klaviyo_removal',
    expect.objectContaining({ p_card: 'build', p_gone: true })
  )
})

it('does not ask about past sends or campaigns already removed', async () => {
  const client = klaviyo(refused(404))
  rows.reference_campaigns = [
    {
      ...(rows.reference_campaigns![0] as object),
      send_at: '2020-01-01T15:00:00Z'
    }
  ]
  rows.build_delivery_jobs = [
    {
      build_id: 'build',
      campaign_id: 'C02',
      message_id: 'M02',
      state: 'blocked',
      intent: 'pullback',
      send_at: '2099-01-02T15:00:00Z'
    }
  ]
  rows.campaign_list_removals = [
    { card_id: 'build', kind: 'build', state: 'removed' }
  ]
  await checkKlaviyoDeletions(db, client, 'store')
  expect(client.get).not.toHaveBeenCalled()
})
