// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import sharp from 'sharp'
import { referenceRegions } from './clone-images'
import { imageDigest } from './clone-quality'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  plan: vi.fn(),
  access: vi.fn(),
  visuals: vi.fn(),
  ai: vi.fn()
}))
vi.mock('./exact-clone', () => ({
  planExactClone: m.plan,
  exactCloneAgent: { version: '2026-12-16.3' }
}))
vi.mock('@/features/ai/run', () => ({ runAi: m.ai }))
vi.mock('./prepare', () => ({ workerBrandContext: m.access }))
vi.mock('./visual-assets', () => ({ brandVisualAssets: m.visuals }))
import { planClaimedExactJob } from './plan-job'
import type { FigmaJob } from './jobs'
import {
  blueprint,
  section,
  text
} from '@/features/email/design-engine/fixtures'
const id = '11111111-1111-4111-8111-111111111111',
  source = blueprint({ sections: [section({ items: [text()] })] })
const job: FigmaJob = {
  id,
  tenant_id: id,
  actor_id: id,
  consumer_kind: 'reference_campaign',
  consumer_id: id,
  consumer_revision: 1,
  state: 'leased',
  result: null,
  error: null,
  lease_token: id,
  lease_until: new Date(Date.now() + 600000).toISOString(),
  request: {
    intent: 'exact-clone',
    workspace: {
      tenantId: id,
      name: 'Example',
      site: 'https://brand.example',
      bookVersion: 1,
      book: '{}',
      colors: { ink: '#222222', paper: '#ffffff', accent: '#123456' },
      fonts: ['Inter'],
      logos: [],
      guidelines: []
    },
    archive: { tenantId: id, name: 'Example', assets: [], knowledge: {} },
    referenceImage: { mediaType: 'image/jpeg', base64: 'aW1hZ2U=' },
    swap: { source },
    exactInputs: { rules: { maxDiscountPercent: 0 }, copy: null }
  }
}
function db(saved = true) {
  const filters: unknown[][] = [],
    update = vi.fn()
  const q = {
    update: (input: unknown) => {
      update(input)
      return q
    },
    eq: (...v: unknown[]) => {
      filters.push(v)
      return q
    },
    gt: (...v: unknown[]) => {
      filters.push(v)
      return q
    },
    select: () => q,
    maybeSingle: async () => ({ data: saved ? { id } : null, error: null })
  }
  return {
    client: {
      from: (table: string) => {
        if (table === 'figma_design_jobs') return q
        const rows =
          table === 'brand_offers'
            ? [{ max_discount_percent: 20, revision: 1 }]
            : []
        const facts = {
          select: () => facts,
          eq: () => facts,
          order: () => facts,
          maybeSingle: async () => ({ data: null, error: null }),
          range: async () => ({ data: rows, error: null }),
          then: (resolve: (value: unknown) => unknown) =>
            Promise.resolve({ data: rows, error: null }).then(resolve)
        }
        return facts
      },
      rpc: vi.fn()
    } as unknown as SupabaseClient<Database>,
    update,
    filters
  }
}
afterEach(() => vi.unstubAllEnvs())
beforeEach(async () => {
  vi.clearAllMocks()
  ;(job.request.referenceImage as { base64: string }).base64 = (
    await sharp({
      create: {
        width: 600,
        height: referenceRegions(source).height,
        channels: 3,
        background: '#ffffff'
      }
    })
      .jpeg()
      .toBuffer()
  ).toString('base64')
  m.plan.mockResolvedValue(source)
  m.access.mockResolvedValue({})
  m.visuals.mockResolvedValue([])
})
describe('durable exact plan before MCP writes', () => {
  it.each([false, true])(
    'clone_v2 blocks a rejected plan before dispatch, cached=%s',
    async (cached) => {
      const changed = structuredClone(job)
      ;(changed.request.archive as { knowledge: unknown }).knowledge = {
        catalog: []
      }
      if (cached) changed.request.document = source
      const hash = imageDigest(
        Buffer.from(
          (changed.request.referenceImage as { base64: string }).base64,
          'base64'
        )
      )
      vi.stubEnv('CLONE_V2', 'true')
      vi.stubEnv(
        'CLONE_V2_CONFIG_JSON',
        JSON.stringify({
          [id]: {
            enabled: true,
            categories: { tenantId: id, categories: [], approval: null },
            references: {
              [hash]: {
                referenceDigest: hash,
                complete: true,
                sections: referenceRegions(source).regions.map((r) => ({
                  sectionId: r.sectionId,
                  category: null,
                  offerRequired: false
                })),
                productRepeatLimits: {},
                imageRepeatLimits: {}
              }
            }
          }
        })
      )
      const d = db()
      await expect(planClaimedExactJob(d.client, changed)).rejects.toThrow('G2')
      const saved = d.update.mock.calls.at(-1)?.[0] as {
        request: Record<string, unknown>
      }
      expect(saved.request.clonePlanGates).toEqual(
        expect.arrayContaining([expect.objectContaining({ gate: 'G2' })])
      )
      expect(saved.request.cloneRejectedDocument).toMatchObject(source)
      if (!cached) expect(saved.request.document).toBeUndefined()
      expect(m.plan).toHaveBeenCalledTimes(cached ? 0 : 1)
      expect(d.filters).toContainEqual(['tenant_id', id])
      expect(d.filters).toContainEqual(['lease_token', id])
    }
  )
  it('stops a shortened source map before any creative call, including a cached plan', async () => {
    const changed = structuredClone(job)
    const reference = (changed.request.swap as { source: typeof source }).source
    reference.sections[0].height += 165
    for (const cached of [false, true]) {
      if (cached) changed.request.document = source
      await expect(planClaimedExactJob(db().client, changed)).rejects.toThrow(
        'verified source pair'
      )
    }
    expect(m.plan).not.toHaveBeenCalled()
    expect(m.ai).not.toHaveBeenCalled()
  })
  it('does not execute an older generic reference job', async () => {
    await expect(
      planClaimedExactJob(db().client, {
        ...job,
        request: { ...job.request, intent: undefined }
      })
    ).rejects.toThrow('Legacy reference remix')
    expect(m.plan).not.toHaveBeenCalled()
  })
  it('requires an exclusive live job lease before any model call', async () => {
    await expect(
      planClaimedExactJob(db().client, {
        ...job,
        state: 'queued',
        lease_token: null,
        lease_until: null
      })
    ).rejects.toThrow('live lease')
    expect(m.plan).not.toHaveBeenCalled()
  })
  it('saves the planned document with tenant and lease predicates before returning it to the worker', async () => {
    const d = db(),
      result = await planClaimedExactJob(d.client, job)
    expect(result.request.document).toMatchObject(source)
    expect(result.request.mode).toBe('document')
    expect(d.filters).toContainEqual(['tenant_id', id])
    expect(d.filters).toContainEqual(['lease_token', id])
    expect(m.plan).toHaveBeenCalledTimes(1)
    await planClaimedExactJob(d.client, result)
    expect(m.plan).toHaveBeenCalledTimes(1)
  })
  it('gives each bounded section group seventy-five seconds without changing global provider settings', async () => {
    m.plan.mockImplementationOnce(async (_input, context) => {
      await context.ai({ purpose: 'plan' })
      return source
    })
    await planClaimedExactJob(db().client, job)
    expect(m.ai).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: 'plan' }),
      expect.objectContaining({ env: process.env, timeoutMs: 75000 })
    )
  })
  it('does not hand an uncommitted plan to the native worker after losing a lease', async () => {
    await expect(planClaimedExactJob(db(false).client, job)).rejects.toThrow(
      'lost its lease'
    )
  })
  it('limits setup designs to chosen product assets while preserving the full brand archive', async () => {
    const assets = [
      { id: 'selected', kind: 'product', details: {} },
      { id: 'other', kind: 'product', details: {} },
      {
        id: 'selected-cutout',
        kind: 'cutout',
        details: { productId: 'selected' }
      },
      { id: 'other-cutout', kind: 'cutout', details: { productId: 'other' } },
      { id: 'brand-photo', kind: 'brand_photo', details: {} }
    ].map((asset) => ({
      ...asset,
      label: asset.id,
      active: true,
      url: `https://brand.example/${asset.id}.png`
    }))
    const archive = { tenantId: id, name: 'Example', assets, knowledge: {} }
    const result = await planClaimedExactJob(db().client, {
      ...job,
      request: {
        ...job.request,
        archive,
        exactInputs: {
          rules: { maxDiscountPercent: 0 },
          copy: null,
          selectedProductIds: ['selected']
        }
      }
    })
    expect(
      m.plan.mock.calls[0][0].archive.assets.map((a: { id: string }) => a.id)
    ).toEqual(['selected', 'selected-cutout', 'brand-photo'])
    expect(
      m.visuals.mock.calls[0][0].assets.map((a: { id: string }) => a.id)
    ).toEqual(['selected', 'selected-cutout', 'brand-photo'])
    expect(result.request.archive).toEqual(archive)
  })
})
