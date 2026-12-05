// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ connected: vi.fn(), execute: vi.fn() }))
vi.mock('./mcp-connection', () => ({
  connectedMcp: m.connected,
  executeMcpRead: m.execute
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
