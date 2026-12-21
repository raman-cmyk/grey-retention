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
import { replicaCheckpointSchema, replicaOutputSchema } from './contracts'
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
  it('restricts a setup to its selected products and no discount without widening the request', async () => {
    const store = { ...(await sampleStoreSource.read(id)), sample: false }
    m.store.mockResolvedValue(store)
    const product = store.products.find((p) => p.featurable)!
    const result = await runCampaignReplica(
      db,
      {
        ...input,
        progress: {
          ...input.progress,
          request: {
            ...input.progress.request,
            selection: { productIds: [product.id], offerCode: null }
          }
        }
      },
      ctx
    )
    expect(result.kind).toBe('ready')
    expect(
      m.agent.mock.calls[0]![1].store.products.map((p: { id: string }) => p.id)
    ).toEqual([product.id])
  })
  it('blocks unavailable selected products before spending instead of choosing another', async () => {
    const result = await runCampaignReplica(
      db,
      {
        ...input,
        progress: {
          ...input.progress,
          request: {
            ...input.progress.request,
            selection: { productIds: ['foreign-product'], offerCode: null }
          }
        }
      },
      ctx
    )
    expect(result).toMatchObject({
      kind: 'blocked',
      message: expect.stringContaining('selected product')
    })
    expect(m.agent).not.toHaveBeenCalled()
  })

  it('bounds all repair findings after adding storage errors so its durable checkpoint remains valid', async () => {
    m.issues.mockReturnValue(
      Array.from(
        { length: 25 },
        (_, i) =>
          `Section 1: Fix product ${i} ${'Long catalog title '.repeat(40)}`
      )
    )
    m.compiled = '<p>' + '🙂'.repeat(16000) + '</p>'
    const first = await runCampaignReplica(db, input, ctx)
    if (first.kind !== 'repair') throw new Error('Expected bounded repair')
    expect(first.progress.issues).toHaveLength(20)
    expect(first.progress.issues[0]).toContain('Reduce redundant markup')
    expect(first.progress.issues.every((issue) => issue.length <= 300)).toBe(
      true
    )
    expect(replicaCheckpointSchema.safeParse(first.progress).success).toBe(true)
  })
  it('passes saved design preferences, customer language and owner examples into the real generator', async () => {
    const store = {
      ...(await sampleStoreSource.read(id)),
      sample: false,
      customerWords: ['A verified customer phrase'],
      ownerExamples: {
        likes: [{ subject: 'A liked example', why: 'Specific voice' }],
        never: []
      }
    }
    m.store.mockResolvedValue(store)
    const result = await runCampaignReplica(db, input, ctx)
    expect(result.kind).toBe('ready')
    expect(m.agent.mock.calls[0]![1].store).toMatchObject({
      customerWords: store.customerWords,
      ownerExamples: store.ownerExamples
    })
    if (result.kind === 'ready') {
      expect(result.progress.candidate?.subject).toBe(result.draft.subject)
      expect(result.progress.storeDigest).toMatch(/^[a-f0-9]{64}$/)
    }
  })
  it('blocks a resumed render correction if the owner changed the brand palette after the candidate was saved', async () => {
    const first = await runCampaignReplica(db, input, ctx)
    if (first.kind !== 'ready') throw new Error('Expected saved candidate')
    const store = await sampleStoreSource.read(id)
    m.store.mockResolvedValue({
      ...store,
      sample: false,
      brand: { ...store.brand, accent: '#b88a3b' }
    })
    const correction = await runCampaignReplica(
      db,
      {
        ...input,
        progress: {
          ...first.progress,
          attempt: 1,
          issues: ['Section 1: Fix its spacing.']
        }
      },
      ctx
    )
    expect(correction).toMatchObject({
      kind: 'blocked',
      message: expect.stringContaining(
        'brand, catalog or approved offers changed'
      )
    })
    expect(m.agent).toHaveBeenCalledTimes(1)
  })
  it('merges a section-only model correction into the durable candidate', async () => {
    const original = {
      subject: 'Keep this subject',
      preview: 'Keep this preview',
      limitations: [],
      sections: [
        { ordinal: 1, purpose: 'Header', html: '<h1>Brand header</h1>' },
        { ordinal: 2, purpose: 'Product', html: '<p>Product original</p>' },
        { ordinal: 3, purpose: 'Footer', html: '<p>Brand signoff</p>' }
      ]
    }
    m.agent.mockResolvedValueOnce({ ok: true, output: original })
    m.issues
      .mockReturnValueOnce(['Section 2: Fix its product link.'])
      .mockReturnValue([])
    const first = await runCampaignReplica(db, input, ctx)
    if (first.kind !== 'repair') throw new Error('Expected scoped repair')
    m.agent.mockResolvedValueOnce({
      ok: true,
      output: {
        subject: 'Changed subject ignored',
        preview: 'Changed preview ignored',
        limitations: [],
        sections: [
          { ordinal: 2, purpose: 'Product', html: '<p>Product corrected</p>' }
        ]
      }
    })
    const second = await runCampaignReplica(
      db,
      { ...input, progress: first.progress },
      ctx
    )
    expect(second.kind).toBe('ready')
    if (second.kind !== 'ready') return
    expect(second.draft.subject).toBe(original.subject)
    expect(second.progress.candidate?.sections).toEqual([
      original.sections[0],
      { ordinal: 2, purpose: 'Product', html: '<p>Product corrected</p>' },
      original.sections[2]
    ])
  })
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
      maxOutputTokens: 14000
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
  it('passes only a confirmed unbilled recovery delay to the durable job', async () => {
    m.agent.mockResolvedValue({
      ok: false,
      code: 'unavailable',
      billing: 'none',
      settled: true,
      runId: id,
      retryAfterSeconds: 29
    })
    expect(await runReplica(db, input, ctx)).toMatchObject({
      kind: 'blocked',
      uncertain: false,
      retryAfterSeconds: 29
    })
  })
  it.each(['unavailable', 'invalid_output', 'incomplete'])(
    'holds an unknown %s result without any retry hint',
    async (code) => {
      m.agent.mockResolvedValue({
        ok: false,
        code,
        runId: id,
        billing: 'unknown',
        reservedMicro: 400,
        settled: false,
        retryAfterSeconds: 29
      })
      const result = await runReplica(db, input, ctx)
      expect(result).toMatchObject({
        kind: 'blocked',
        uncertain: true,
        message: expect.stringContaining('remains held')
      })
      expect(result).not.toHaveProperty('retryAfterSeconds')
    }
  )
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
        ai: expect.any(Function)
      })
    )
    if (r.kind === 'ready') {
      expect(r.proposal.steps).toEqual([])
      expect(r.proposal.content).toContain('```html')
      expect(r.proposal.content).toContain('Reference: library ' + id)
      expect(r.proposal.content).toContain('do not score aesthetics')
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
