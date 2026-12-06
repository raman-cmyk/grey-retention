// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => null }))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { KlaviyoMcpClient } from '@/lib/providers/klaviyo/mcp'
import { runGrosWork } from './work-worker'
const id = '00000000-0000-4000-8000-000000000010',
  tenant = '00000000-0000-4000-8000-000000000101',
  lease = '00000000-0000-4000-8000-000000000011'
const proposal = {
  kind: 'email',
  title: 'Original draft',
  summary: 'A new template',
  content: 'Draft content',
  steps: [
    {
      tool: 'create_email_template',
      label: 'Create new template',
      argumentsJson: '{"name":"Original"}'
    }
  ]
}
function fixture(checkpoint: unknown = {}) {
  const saved: Record<string, unknown>[] = []
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'claim_gros_work')
      return { data: { id, tenant, lease, proposal, checkpoint }, error: null }
    saved.push(structuredClone(args))
    return { data: null, error: null }
  })
  const createDraft = vi.fn(async () => ({ data: { id: 'newTemplate' } })),
    call = vi.fn(async () => ({ data: { id: 'newTemplate' } }))
  const client = {
    createDraft,
    call,
    tools: vi.fn(async () => [
      {
        name: 'create_email_template',
        inputSchema: { properties: { name: { type: 'string' } } }
      },
      {
        name: 'get_email_template',
        inputSchema: { properties: { id: { type: 'string' } } }
      }
    ])
  } as unknown as KlaviyoMcpClient
  return {
    db: { rpc } as unknown as SupabaseClient<Database>,
    saved,
    client,
    createDraft,
    call
  }
}
describe('version-confirmed draft jobs', () => {
  it('persists write intent before dispatch and verifies the returned object before success', async () => {
    const f = fixture()
    f.createDraft.mockImplementationOnce(async () => {
      expect(f.saved.at(-1)).toMatchObject({
        state: 'running',
        checkpoint: { inFlight: true, next: 0 }
      })
      return { data: { id: 'newTemplate' } }
    })
    await runGrosWork(f.db, id, {
      enabled: () => true,
      preflight: async () => {},
      connect: async () => f.client
    })
    expect(f.createDraft).toHaveBeenCalledOnce()
    expect(f.call).toHaveBeenCalledWith('get_email_template', {
      id: 'newTemplate'
    })
    expect(f.saved.at(-1)).toMatchObject({
      state: 'succeeded',
      checkpoint: {
        next: 1,
        inFlight: false,
        results: [{ id: 'newTemplate', verified: true }]
      }
    })
  })
  it('never dispatches while locked, or after a prior in-flight outcome was lost', async () => {
    const locked = fixture()
    await runGrosWork(locked.db, id, { enabled: () => false })
    expect(locked.createDraft).not.toHaveBeenCalled()
    expect(locked.saved.at(-1)).toMatchObject({ state: 'blocked' })
    const lost = fixture({ next: 0, inFlight: true, results: [] })
    await runGrosWork(lost.db, id, {
      enabled: () => true,
      preflight: async () => {},
      connect: async () => lost.client
    })
    expect(lost.createDraft).not.toHaveBeenCalled()
    expect(lost.saved.at(-1)).toMatchObject({ state: 'unknown' })
  })
  it('preserves uncertainty after a timeout and never retries the mutation inside the job', async () => {
    const f = fixture()
    f.createDraft.mockRejectedValueOnce(new Error('network timeout'))
    await runGrosWork(f.db, id, {
      enabled: () => true,
      preflight: async () => {},
      connect: async () => f.client
    })
    expect(f.createDraft).toHaveBeenCalledOnce()
    expect(f.saved.at(-1)).toMatchObject({
      state: 'unknown',
      checkpoint: { inFlight: true }
    })
  })
  it('retains a known creation when read-back fails, without claiming verification', async () => {
    const f = fixture()
    f.call.mockRejectedValueOnce(new Error('read unavailable'))
    await runGrosWork(f.db, id, {
      enabled: () => true,
      preflight: async () => {},
      connect: async () => f.client
    })
    expect(f.saved.at(-1)).toMatchObject({
      state: 'unknown',
      checkpoint: { next: 1, results: [{ id: 'newTemplate', verified: false }] }
    })
  })
})
