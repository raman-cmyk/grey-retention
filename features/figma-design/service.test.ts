// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
const plan = vi.hoisted(() => vi.fn())
vi.mock('./plan-job', () => ({ planClaimedExactJob: plan }))
import { claimNativeDesign } from './service'
const id = '11111111-1111-4111-8111-111111111111'
const job = {
  id,
  tenant_id: id,
  actor_id: id,
  consumer_kind: 'reference_campaign',
  consumer_id: id,
  consumer_revision: 1,
  request: {},
  state: 'leased',
  result: null,
  error: null,
  lease_token: id,
  lease_until: new Date(Date.now() + 60000).toISOString()
}
describe('safe exact-planner diagnostics', () => {
  it.each([
    [
      'Exact clone blocked: Unsupported graphic',
      'Exact clone blocked: Unsupported graphic'
    ],
    [
      'provider request contained a private value',
      'Exact reference reconstruction could not finish.'
    ]
  ])('preserves only known bounded diagnostics', async (message, expected) => {
    const rpc = vi.fn(async (name: string) => ({
      data: name === 'claim_figma_design' ? job : null,
      error: null
    }))
    plan.mockRejectedValueOnce(new Error(message))
    await expect(
      claimNativeDesign({ rpc } as unknown as SupabaseClient<Database>)
    ).rejects.toThrow('needs review')
    const saved = rpc.mock.calls[1] as unknown as [
      string,
      { output: { error: string } }
    ]
    expect(saved[0]).toBe('finish_figma_design')
    expect(saved[1].output.error).toContain(expected)
    expect(saved[1].output.error.length).toBeLessThanOrEqual(400)
  })
})
