// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ connected: vi.fn(), execute: vi.fn() }))
const offers = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/features/offers/source', () => ({
  SupabaseOfferSource: class {
    offers = offers.read
  }
}))
vi.mock('./mcp-connection', () => ({
  connectedMcp: m.connected,
  executeMcpRead: m.execute
}))
const shop = vi.hoisted(() => ({ askStore: vi.fn(), connected: vi.fn() }))
vi.mock('@/features/shopify/chat', () => ({ askStore: shop.askStore }))
vi.mock('@/features/shopify/connection', () => ({
  storeConnected: shop.connected
}))
import { databaseGrosTools } from './tools'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

const tenant = '00000000-0000-4000-8000-000000000101'
const original = 'What was the LTV of last 2 months?'
const proposal = {
  name: 'analytics' as const,
  question: 'Average revenue per order for October and November in UTC',
  id: null
}
function database() {
  const rpc = vi.fn(async () => ({ data: 'test-key', error: null }))
  return { db: { rpc } as unknown as SupabaseClient<Database>, rpc }
}
beforeEach(() => vi.clearAllMocks())
describe('workspace snapshot', () => {
  it('stays inside the tool size limit for a long brand profile and many campaigns', async () => {
    const long = 'x'.repeat(5000)
    const campaigns = Array.from({ length: 12 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      title: 't'.repeat(300),
      goal: 'g'.repeat(1000),
      delivery_state: 'draft',
      copy_state: 'ready',
      calendar_state: 'planned'
    }))
    const tables: Record<string, unknown> = {
      brand_profiles: {
        brand_name: 'Cedar & Co',
        domain: 'example.com',
        positioning: long,
        voice: long,
        prohibitions: long,
        synthetic: false,
        updated_at: '2026-12-21T00:00:00Z'
      },
      campaigns,
      workspace_connections: null
    }
    const limit = vi.fn()
    const db = {
      from: (table: string) => {
        const query = {
          select: () => query,
          eq: () => query,
          is: () => query,
          order: () => query,
          limit: async (n: number) => {
            limit(n)
            return { data: tables[table], error: null }
          },
          maybeSingle: async () => ({ data: tables[table], error: null })
        }
        return query
      }
    } as unknown as SupabaseClient<Database>
    offers.read.mockResolvedValueOnce({
      maxDiscountPercent: 20,
      codes: Array.from({ length: 30 }, (_, i) => ({
        code: `CODE${i}`,
        percent: 10,
        expiresAt: null
      }))
    })
    const result = await databaseGrosTools(db, tenant).execute({
      name: 'workspace',
      question: null,
      id: null
    })
    const data = result.data as {
      brand: { voice: string }
      campaigns: { goal: string }[]
      offers: { codes: unknown[] }
    }
    expect(limit).toHaveBeenCalledWith(12)
    expect(data.brand.voice.startsWith('xxx')).toBe(true)
    expect(Array.from(data.brand.voice)).toHaveLength(1201)
    expect(data.campaigns).toHaveLength(12)
    expect(data.campaigns[0]!.goal).toHaveLength(121)
    expect(data.offers.codes).toHaveLength(10)
    expect(JSON.stringify(data).length).toBeLessThan(10000)
  })
})
describe('days he is closed (GROS-SMART-011)', () => {
  it('are in the snapshot of every question, and unknown is never none', async () => {
    let closed: unknown = {
      data: [{ id: 'a', starts_on: '2027-01-03', ends_on: '2027-01-10' }],
      error: null
    }
    const seen: unknown[][] = []
    const db = {
      from: (table: string) => {
        const query = {
          select: () => query,
          eq: (...args: unknown[]) => {
            seen.push([table, ...args])
            return query
          },
          is: () => query,
          gte: () => query,
          order: () => query,
          limit: async () =>
            table === 'closed_days' ? closed : { data: [], error: null },
          maybeSingle: async () => ({ data: null, error: null })
        }
        return query
      }
    } as unknown as SupabaseClient<Database>
    const read = async () =>
      (
        await databaseGrosTools(db, tenant).execute({
          name: 'workspace',
          question: null,
          id: null
        })
      ).data as { closed_days: unknown }
    expect((await read()).closed_days).toEqual([
      { from: '2027-01-03', to: '2027-01-10' }
    ])
    expect(seen).toContainEqual(['closed_days', 'tenant_id', tenant])
    // A long list says that it goes on.
    closed = {
      data: Array.from({ length: 23 }, (_, i) => ({
        id: `c${i}`,
        starts_on: `2027-${String(1 + (i % 12)).padStart(2, '0')}-01`,
        ends_on: `2027-${String(1 + (i % 12)).padStart(2, '0')}-02`
      })),
      error: null
    }
    const long = (await read()).closed_days as unknown[]
    expect(long).toHaveLength(21)
    expect(long.at(-1)).toEqual({ more_later: 3 })
    closed = { data: null, error: { code: 'XX000' } }
    expect((await read()).closed_days).toContain('unknown')
  })
})
describe('the connected Shopify store', () => {
  it('is named in the workspace only when there is one to ask', async () => {
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
      order: () => query,
      limit: async () => ({ data: [], error: null }),
      maybeSingle: async () => ({ data: null, error: null })
    }
    const db = {
      from: () => query
    } as unknown as SupabaseClient<Database>
    const read = async () =>
      (
        await databaseGrosTools(db, tenant).execute({
          name: 'workspace',
          question: null,
          id: null
        })
      ).data
    shop.connected.mockResolvedValueOnce(true)
    expect(await read()).toMatchObject({ shopify: 'connected' })
    expect(shop.connected).toHaveBeenCalledWith(db, tenant)
    shop.connected.mockResolvedValueOnce(false)
    expect(await read()).not.toHaveProperty('shopify')
  })
  it('asks this workspace’s store only, for products or codes', async () => {
    shop.askStore.mockResolvedValueOnce({
      products: [{ title: 'Canvas Tote' }]
    })
    const { db } = database()
    expect(
      await databaseGrosTools(db, tenant).execute({
        name: 'shopify',
        question: 'canvas tote',
        id: 'products'
      })
    ).toMatchObject({ data: { products: [{ title: 'Canvas Tote' }] } })
    expect(shop.askStore).toHaveBeenCalledWith(db, tenant, {
      what: 'products',
      words: 'canvas tote'
    })
  })
})
describe('real-brand campaign planning', () => {
  it.each(['plan', 'pulse'])(
    'does not hand the assistant example facts from a sample %s',
    async (source) => {
      const row = {
        id: 'run',
        state: 'waiting_offers',
        plan: {
          sample: source === 'plan',
          slots: [{ title: 'Example product' }]
        },
        pulse: { sample: source === 'pulse', facts: ['Example sales'] }
      }
      const eq = vi.fn().mockReturnThis()
      const query = {
        select: vi.fn().mockReturnThis(),
        eq,
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue({ data: [row], error: null })
      }
      const db = {
        from: vi.fn(() => query)
      } as unknown as SupabaseClient<Database>
      const result = await databaseGrosTools(db, tenant).execute({
        name: 'plan',
        question: null,
        id: null
      })
      expect(eq).toHaveBeenCalledWith('tenant_id', tenant)
      expect(result.data).toEqual([
        expect.objectContaining({
          sample: true,
          note: expect.stringContaining('example data')
        })
      ])
      expect(JSON.stringify(result.data)).not.toMatch(
        /Example product|Example sales/
      )
    }
  )
  it('keeps the full saved real plan available for follow-up work', async () => {
    const row = {
      id: 'real-run',
      state: 'planned',
      plan: { sample: false, slots: [] },
      pulse: { sample: false }
    }
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [row], error: null })
    }
    const db = {
      from: vi.fn(() => query)
    } as unknown as SupabaseClient<Database>
    expect(
      (
        await databaseGrosTools(db, tenant).execute({
          name: 'plan',
          question: null,
          id: null
        })
      ).data
    ).toEqual([row])
  })
})
describe('analytics metric preservation', () => {
  it('sends the original LTV request to native analytics even when the model proposes AOV', async () => {
    const { db } = database()
    const analytics = vi.fn(async () => ({ answer: 'Current CLV snapshot' }))
    const result = await databaseGrosTools(db, tenant, {
      question: original,
      analytics
    }).execute(proposal)
    expect(analytics).toHaveBeenCalledOnce()
    const sent = analytics.mock.calls[0] as unknown as [string]
    expect(sent[0]).toContain(JSON.stringify(original))
    expect(sent[0]).toContain(JSON.stringify(proposal.question))
    expect(result.tool).toEqual(proposal)
    expect(result.data).toEqual({ answer: 'Current CLV snapshot' })
  })
  it('preserves the same user intent through MCP and keeps the original checkpoint identity', async () => {
    const { db, rpc } = database()
    const remote = {}
    m.connected.mockResolvedValueOnce(remote)
    m.execute.mockResolvedValueOnce({ answer: 'Current CLV snapshot' })
    const result = await databaseGrosTools(db, tenant, {
      question: original
    }).execute(proposal)
    expect(m.execute).toHaveBeenCalledOnce()
    expect(m.execute.mock.calls[0]![0]).toBe(remote)
    expect(m.execute.mock.calls[0]![1].question).toContain(
      JSON.stringify(original)
    )
    expect(result.tool).toEqual(proposal)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('refuses an oversized context without truncating the requested metric or buying a query', async () => {
    const { db, rpc } = database()
    const analytics = vi.fn()
    const result = await databaseGrosTools(db, tenant, {
      question: `${'context '.repeat(400)}${original}`,
      analytics
    }).execute(proposal)
    expect(result.data).toMatchObject({
      error: expect.stringContaining('one focused analytics question')
    })
    expect(analytics).not.toHaveBeenCalled()
    expect(m.connected).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
})
