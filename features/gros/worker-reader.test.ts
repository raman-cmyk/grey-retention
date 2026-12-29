// @vitest-environment node
import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ agent: vi.fn(), tools: vi.fn() }))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.agent }))
vi.mock('./tools', () => ({ databaseGrosTools: m.tools, toolLabels: {} }))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiCall } from '@/features/agents/runtime'
import type { Database } from '@/lib/supabase/database.types'
import { emptyCheckpoint } from './agent-contract'
import { runGrosTurn } from './worker'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`

it('reads the store for the person who asked, on the store’s clock', async () => {
  const query = {
    select: () => query,
    eq: () => query,
    neq: () => query,
    order: () => query,
    limit: async () => ({ data: [], error: null }),
    single: async () => ({
      data: { timezone: 'Asia/Kathmandu' },
      error: null
    })
  }
  const db = {
    from: () => query,
    rpc: async (name: string) => ({
      data:
        name === 'claim_gros_turn'
          ? {
              id: id(1),
              tenant: id(2),
              actor: id(3),
              chat: id(4),
              campaign: null,
              lease: id(5),
              question: 'What goes out this week?',
              history: [],
              checkpoint: emptyCheckpoint()
            }
          : null,
      error: null
    })
  } as unknown as SupabaseClient<Database>
  m.tools.mockReturnValue({ execute: async () => ({ data: null }) })
  m.agent.mockResolvedValue({
    ok: true,
    output: { message: 'Nothing yet.', tools: [], followUps: [], draft: null }
  })
  await runGrosTurn(db, id(1), { ai: vi.fn() as unknown as AiCall })
  expect(m.tools).toHaveBeenCalledWith(
    db,
    id(2),
    expect.objectContaining({
      actor: id(3),
      chat: id(4),
      timezone: 'Asia/Kathmandu'
    })
  )
})
