// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
import { queueFigmaDesign, figmaOutcome, figmaReceiptSchema } from './jobs'
const id = '11111111-1111-4111-8111-111111111111',
  tenant = '22222222-2222-4222-8222-222222222222'
const c = {
  tenantId: tenant,
  actorId: id,
  kind: 'chat' as const,
  id,
  revision: 1
}
const job = {
  id,
  tenant_id: tenant,
  actor_id: id,
  consumer_kind: 'chat' as const,
  consumer_id: id,
  consumer_revision: 1,
  request: {},
  state: 'queued' as const,
  result: null,
  error: null,
  lease_token: null,
  lease_until: null
}
describe('shared native design queue', () => {
  it('keeps the budget-pause message stable when the ordinary consumer polls the queued job', () => {
    const request = {
      cloneBudgetPause: {
        ceilingMicro: 3000000,
        actualMicro: 2000000,
        heldMicro: 900000,
        remainingMicro: 100000,
        requiredMicro: 200000
      }
    }
    expect(figmaOutcome({ ...job, request })).toEqual({
      kind: 'waiting',
      job: id,
      message:
        "Paused at this design's spending limit. Saved work is preserved."
    })
    expect(figmaOutcome({ ...job, state: 'leased', request }).message).toBe(
      'Designing in Figma with your brand workspace'
    )
    expect(
      figmaOutcome({ ...job, request: { cloneBudgetPause: {} } }).message
    ).toBe('Designing in Figma with your brand workspace')
  })
  it('polls a frozen job without rebuilding its context or issuing duplicate writes', async () => {
    const filters: unknown[][] = [],
      rpc = vi.fn(),
      prepare = vi.fn()
    const chain = {
      select: () => chain,
      eq: (...a: unknown[]) => {
        filters.push(a)
        return chain
      },
      maybeSingle: async () => ({ data: job, error: null })
    }
    const db = { from: () => chain, rpc } as unknown as SupabaseClient<Database>
    expect((await queueFigmaDesign(db, c, prepare)).id).toBe(id)
    expect(filters).toContainEqual(['tenant_id', tenant])
    expect(filters).toContainEqual(['actor_id', id])
    expect(prepare).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
  it('does not repeat unknown external writes', () => {
    expect(
      figmaOutcome({
        ...job,
        state: 'unknown',
        error: 'Inspect the saved receipt'
      })
    ).toEqual({ kind: 'blocked', message: 'Inspect the saved receipt' })
  })
  it('refuses a result URL pointing at a different file', () => {
    const receipt = {
      draft: {
        subject: 'Daily care',
        preview: '',
        html: '<h1>Care</h1>',
        links: []
      },
      figma: {
        fileKey: 'fixture',
        frameId: '1:2',
        url: 'https://www.figma.com/design/other?node-id=1-2'
      }
    }
    expect(figmaReceiptSchema.safeParse(receipt).success).toBe(false)
  })
})
