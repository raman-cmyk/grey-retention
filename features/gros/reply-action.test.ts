// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  db: vi.fn(),
  results: vi.fn(),
  revalidate: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.auth
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.db }))
vi.mock('@/features/klaviyo/results/read', () => ({
  listEmailResults: mocks.results
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }))
import { askWorkspace } from './reply-action'
const tenant = '00000000-0000-4000-8000-000000000101'
const chat = '00000000-0000-4000-8000-000000000201'
const input = {
  chat: null,
  request: '11111111-1111-4111-8111-111111111111',
  question: 'Show campaign status',
  campaign: null
}
function database(over: Record<string, unknown> = {}) {
  const calls: { table: string; steps: unknown[][] }[] = []
  const answers: Record<string, unknown> = {
    conversations: { data: { id: chat }, error: null },
    campaigns: { data: [], error: null },
    workspace_connections: { data: { account_currency: 'USD' }, error: null },
    chat_messages: { data: { body: 'Original saved snapshot' }, error: null },
    ...over
  }
  const rpc = vi.fn().mockResolvedValue({ data: chat, error: null })
  return {
    calls,
    rpc,
    from(table: string) {
      const steps: unknown[][] = []
      calls.push({ table, steps })
      const step =
        (key: string) =>
        (...args: unknown[]) => {
          steps.push([key, ...args])
          return chain
        }
      const chain = {
        select: step('select'),
        eq: step('eq'),
        is: step('is'),
        order: step('order'),
        limit: async () => answers[table],
        maybeSingle: async () => answers[table],
        single: async () => answers[table]
      }
      return chain
    }
  }
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AUTH_MODE', 'supabase')
  mocks.auth.mockResolvedValue({
    kind: 'client',
    tenantId: tenant,
    userId: 'user1',
    tenantRole: 'owner'
  })
  mocks.results.mockResolvedValue([])
})
describe('Ask GROS read action', () => {
  it('authenticates and validates before database reads', async () => {
    expect(await askWorkspace({ ...input, question: '' })).toHaveProperty(
      'error'
    )
    expect(mocks.auth).toHaveBeenCalledWith('client')
    expect(mocks.db).not.toHaveBeenCalled()
  })
  it('refuses an inaccessible conversation before reading workspace data', async () => {
    const db = database({ conversations: { data: null, error: null } })
    mocks.db.mockResolvedValue(db)
    expect(await askWorkspace({ ...input, chat })).toHaveProperty('error')
    expect(mocks.results).not.toHaveBeenCalled()
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('scopes reads to the session tenant, creates without a campaign, and returns the persisted snapshot on replay', async () => {
    const db = database()
    mocks.db.mockResolvedValue(db)
    expect(await askWorkspace(input)).toEqual({
      chat,
      body: 'Original saved snapshot'
    })
    for (const c of db.calls)
      expect(c.steps).toContainEqual(['eq', 'tenant_id', tenant])
    expect(db.rpc).toHaveBeenCalledWith(
      'save_gros_read_reply',
      expect.objectContaining({
        t: tenant,
        request: input.request,
        title: input.question
      })
    )
    expect(db.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.revalidate).toHaveBeenCalledWith('/gros')
  })
  it('fails closed for unread campaigns, unavailable context, and refused persistence', async () => {
    const db = database({ campaigns: { data: null, error: { code: '42501' } } })
    mocks.db.mockResolvedValue(db)
    expect(await askWorkspace(input)).toHaveProperty('error')
    expect(db.rpc).not.toHaveBeenCalled()
    mocks.db.mockResolvedValue(database())
    expect(await askWorkspace({ ...input, campaign: chat })).toHaveProperty(
      'error'
    )
    const fail = database()
    fail.rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
    mocks.db.mockResolvedValue(fail)
    expect(await askWorkspace(input)).toHaveProperty('error')
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
})
