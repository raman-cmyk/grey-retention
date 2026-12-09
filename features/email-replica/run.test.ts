// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  agent: vi.fn(),
  source: vi.fn(),
  store: vi.fn(),
  issues: vi.fn()
}))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.agent }))
vi.mock('./source', () => ({ readReplicaSource: m.source }))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: m.store })
}))
vi.mock('./compile', async (original) => ({
  ...(await original<typeof import('./compile')>()),
  replicaIssues: m.issues
}))
import { runReplica } from './run'
import { sampleStoreSource } from '@/features/email-build/ports'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { AiCall, RunLog } from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'
const id = '00000000-0000-4000-8000-000000000001'
const input = {
  tenant: id,
  chat: id,
  turn: id,
  progress: {
    request: {
      source: 'library' as const,
      id,
      title: 'My brand replica',
      brief: 'Match this layout',
      plannedDate: null
    },
    attempt: 0 as const,
    inFlight: false,
    candidate: null,
    digest: null,
    issues: []
  }
}
const ctx = {
  ai: vi.fn() as AiCall,
  memory: {} as MemoryStore,
  log: {} as RunLog
}
const db = {
  from: () => {
    throw new Error('No offers configured')
  }
} as unknown as SupabaseClient<Database>
beforeEach(async () => {
  vi.clearAllMocks()
  m.source.mockResolvedValue({
    html: '<p>Reference</p>',
    sections: [],
    images: [],
    visualMap: [],
    names: [],
    subject: 'Reference',
    digest: 'current'
  })
  m.store.mockResolvedValue({
    ...(await sampleStoreSource.read(id)),
    sample: false
  })
  m.agent.mockResolvedValue({
    ok: true,
    output: {
      subject: 'A new staple',
      preview: 'Find your fit',
      sections: [
        { ordinal: 1, purpose: 'Hero', html: '<h1>Our collection</h1>' }
      ],
      limitations: []
    }
  })
  m.issues.mockReturnValue([])
})
describe('reference replication agent orchestration', () => {
  it('passes a confirmed overload delay to the durable job instead of hiding the recovery hint', async () => {
    m.agent.mockResolvedValue({
      ok: false,
      code: 'unavailable',
      runId: id,
      retryAfterSeconds: 29
    })
    expect(await runReplica(db, input, ctx)).toMatchObject({
      kind: 'blocked',
      uncertain: true,
      retryAfterSeconds: 29
    })
  })
  it.each(['timeout', 'unavailable'])(
    'preserves an uncertain %s result instead of offering a silent retry',
    async (code) => {
      m.agent.mockResolvedValue({ ok: false, code, runId: id })
      expect(await runReplica(db, input, ctx)).toMatchObject({
        kind: 'blocked',
        uncertain: true,
        message: expect.stringContaining('not repeated')
      })
    }
  )
  it("never sends a cut-out's signed link to the model (IMG-CUT-002)", async () => {
    const sample = await sampleStoreSource.read(id)
    m.store.mockResolvedValue({
      ...sample,
      sample: false,
      products: sample.products.map((p) => ({
        ...p,
        cutout: {
          image: 'https://db.test/sign/product-cutouts/cut/a.png?token=secret',
          width: 374,
          height: 913
        }
      }))
    })
    expect((await runReplica(db, input, ctx)).kind).toBe('ready')
    const sent = m.agent.mock.calls[0]![1]
    expect(sent.store.products.length).toBeGreaterThan(0)
    expect(JSON.stringify(sent)).not.toContain('token=secret')
    expect(JSON.stringify(sent)).not.toContain('cutout')
  })
  it('uses the shared budgeted runtime, brand memory and reference visuals', async () => {
    const r = await runReplica(db, input, ctx)
    expect(r.kind).toBe('ready')
    expect(m.agent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'reference-email-replicator',
        usesBrandBook: true
      }),
      expect.objectContaining({
        reference: expect.any(Object),
        store: expect.objectContaining({ products: expect.any(Array) }),
        offers: { maxDiscountPercent: 0, codes: [] }
      }),
      expect.objectContaining({
        tenantId: id,
        callerKey: `replica:${id}:0`,
        ai: ctx.ai
      })
    )
    if (r.kind === 'ready') {
      expect(r.proposal.steps).toEqual([])
      expect(r.proposal.content).toContain('```html')
      expect(r.proposal.content).toContain('Reference: library ' + id)
      expect(r.proposal.content).toContain('not been scored')
    }
  })
  it('blocks sample brands and changed references before paying for generation', async () => {
    m.store.mockResolvedValueOnce({
      ...(await sampleStoreSource.read(id)),
      sample: true
    })
    expect((await runReplica(db, input, ctx)).kind).toBe('blocked')
    expect(
      (
        await runReplica(
          db,
          { ...input, progress: { ...input.progress, digest: 'old' } },
          ctx
        )
      ).kind
    ).toBe('blocked')
    expect(m.agent).not.toHaveBeenCalled()
  })
  it('filters unfeaturable products and refuses an empty real catalog', async () => {
    m.store.mockResolvedValue({
      ...(await sampleStoreSource.read(id)),
      sample: false,
      products: []
    })
    expect((await runReplica(db, input, ctx)).kind).toBe('blocked')
    expect(m.agent).not.toHaveBeenCalled()
  })
  it('repairs once and then stops instead of returning generic coded blocks', async () => {
    m.issues.mockReturnValue(['Remove the source image'])
    const first = await runReplica(db, input, ctx)
    expect(first.kind).toBe('repair')
    if (first.kind !== 'repair') return
    expect(first.progress).toMatchObject({
      attempt: 1,
      inFlight: false,
      digest: 'current',
      issues: ['Remove the source image']
    })
    const next = await runReplica(
      db,
      { ...input, progress: first.progress },
      ctx
    )
    expect(next.kind).toBe('blocked')
    expect(m.agent.mock.calls[1]![1].repair).toMatchObject({
      issues: ['Remove the source image']
    })
  })
})
