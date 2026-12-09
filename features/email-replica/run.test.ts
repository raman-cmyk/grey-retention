// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  agent: vi.fn(),
  source: vi.fn(),
  store: vi.fn(),
  issues: vi.fn(),
  compiled: null as string | null
}))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.agent }))
vi.mock('./source', () => ({ readReplicaSource: m.source }))
vi.mock('@/features/brand/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: m.store })
}))
vi.mock('./compile', async (original) => {
  const actual = await original<typeof import('./compile')>()
  return {
    ...actual,
    replicaIssues: m.issues,
    compileReplica: (...args: Parameters<typeof actual.compileReplica>) =>
      m.compiled ?? actual.compileReplica(...args)
  }
})
import { runReplica, runCampaignReplica } from './run'
import { replicaOutputSchema } from './contracts'
import { sampleStoreSource } from '@/features/email/build/ports'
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
  m.compiled = null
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
  it('edits the saved candidate through the copy model without resending archived HTML', async () => {
    m.issues.mockReturnValueOnce(['Fix the contrast.']).mockReturnValue([])
    const first = await runCampaignReplica(db, input, ctx)
    expect(first.kind).toBe('repair')
    if (first.kind !== 'repair') return
    const second = await runCampaignReplica(
      db,
      { ...input, progress: first.progress },
      ctx
    )
    expect(second.kind).toBe('ready')
    const [definition, data] = m.agent.mock.calls[1]!
    expect(definition).toMatchObject({
      name: 'reference-email-replicator',
      promptKey: 'reference-email-repair',
      purpose: 'copy',
      usesBrandBook: true,
      maxOutputTokens: 10000
    })
    const task = JSON.parse(definition.task(data))
    expect(task.reference.html).toBeNull()
    expect(task.repair.candidate).toEqual(first.progress.candidate)
    expect(task.repair.issues).toEqual(['Fix the contrast.'])
    expect(definition.images(data)).toEqual(data.images)
    expect(m.agent.mock.calls[0]![0]).toMatchObject({
      name: 'reference-email-replicator',
      purpose: 'plan'
    })
  })
  it('repairs a compiled draft above the storage boundary once instead of truncating or losing it', async () => {
    m.compiled = '<p>' + '🙂'.repeat(16000) + '</p>'
    const first = await runCampaignReplica(db, input, ctx)
    expect(first.kind).toBe('repair')
    if (first.kind !== 'repair') return
    expect(first.progress.issues).toContainEqual(
      expect.stringContaining('Reduce redundant markup')
    )
    const second = await runCampaignReplica(
      db,
      { ...input, progress: first.progress },
      ctx
    )
    expect(second).toMatchObject({
      kind: 'blocked',
      message: expect.stringContaining('still needs changes')
    })
    expect(m.agent).toHaveBeenCalledTimes(2)
  })
  it('saves a complete large campaign artifact without the smaller chat-proposal envelope', async () => {
    const output = {
      subject: 'An everyday staple',
      preview: 'Made for your routine',
      sections: Array.from({ length: 3 }, (_, i) => ({
        ordinal: i + 1,
        purpose: 'Product section',
        html: `<p>${'Brand story '.repeat(550)}Section ${i + 1} complete</p>`
      })),
      limitations: []
    }
    expect(JSON.stringify(output).length).toBeGreaterThan(16000)
    expect(replicaOutputSchema.safeParse(output).success).toBe(true)
    m.agent.mockResolvedValue({ ok: true, output })
    const result = await runCampaignReplica(db, input, ctx)
    expect(result.kind).toBe('ready')
    if (result.kind === 'ready') {
      expect(result.draft.html).toContain('Section 3 complete')
      expect(result.draft.html.length).toBeGreaterThan(16000)
      expect(result.draft.subject).toBe(output.subject)
      expect(result).not.toHaveProperty('proposal')
    }
    expect(await runReplica(db, input, ctx)).toMatchObject({
      kind: 'blocked',
      message: expect.stringContaining('campaign designer')
    })
  })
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
