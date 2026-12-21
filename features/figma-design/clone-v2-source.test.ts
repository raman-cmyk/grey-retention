// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ offers: vi.fn() }))
vi.mock('@/features/plan/offers/source', () => ({
  SupabaseOfferSource: class {
    offers = m.offers
  }
}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { enforceCurrentClonePlan } from './clone-v2-source'
import { categoryMapDigest, ClonePlanBlocked } from './clone-plan-gates'
import { imageDigest } from './clone-quality'
import { blueprint, section } from '@/features/email/design-engine/fixtures'
const tenant = '11111111-1111-4111-8111-111111111111'
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})
function input() {
  return {
    tenantId: tenant,
    original: Buffer.from('source'),
    document: blueprint({
      margin: { top: 0, bottom: 0 },
      bottom: 0,
      sections: [section({ items: [], height: 100 })]
    }),
    archive: {
      tenantId: tenant,
      name: 'Sample',
      assets: [],
      knowledge: { catalog: [] }
    },
    rules: { offer: null }
  }
}
function enable() {
  const categories = {
    tenantId: tenant,
    categories: [],
    approval: {
      digest: '',
      approvedBy: tenant,
      approvedAt: '2026-12-16T00:00:00Z'
    }
  }
  categories.approval.digest = categoryMapDigest(categories)
  const hash = imageDigest(Buffer.from('source'))
  const evidence = {
    referenceDigest: hash,
    complete: true,
    sections: [{ sectionId: 's1', category: null, offerRequired: true }],
    productRepeatLimits: {},
    imageRepeatLimits: {}
  }
  const config = {
    [tenant]: { enabled: true, categories, references: { [hash]: evidence } }
  }
  vi.stubEnv('CLONE_V2', 'true')
  vi.stubEnv('CLONE_V2_CONFIG_JSON', JSON.stringify(config))
  return config[tenant]
}
function database(config?: unknown) {
  const filters: unknown[][] = []
  const q = {
    select: () => q,
    eq: (...v: unknown[]) => {
      filters.push(v)
      return q
    },
    order: () => q,
    maybeSingle: async () => ({
      data: config ? { config } : null,
      error: null
    }),
    range: async () => ({ data: [], error: null })
  }
  return {
    client: { from: () => q } as unknown as SupabaseClient<Database>,
    filters
  }
}
describe('authoritative Phase 1 gate facts', () => {
  it('applies the same gates to a database-only rollout without the environment flag', async () => {
    const config = enable()
    vi.unstubAllEnvs()
    m.offers.mockResolvedValue({
      maxDiscountPercent: 20,
      codes: [{ code: 'SAVE20', percent: 20, expiresAt: null }]
    })
    await expect(
      enforceCurrentClonePlan(database(config).client, input())
    ).rejects.toBeInstanceOf(ClonePlanBlocked)
    expect(m.offers).toHaveBeenCalledWith(tenant)
  })
  it('does not query providers while disabled', async () => {
    const d = database()
    expect(await enforceCurrentClonePlan(d.client, input())).toBeNull()
    expect(m.offers).not.toHaveBeenCalled()
  })
  it('catches an approved offer omitted from the old packet', async () => {
    enable()
    m.offers.mockResolvedValue({
      maxDiscountPercent: 20,
      codes: [{ code: 'SAVE20', percent: 20, expiresAt: null }]
    })
    const d = database()
    try {
      await enforceCurrentClonePlan(d.client, input())
      throw Error('must block')
    } catch (e) {
      expect(e).toBeInstanceOf(ClonePlanBlocked)
      expect((e as ClonePlanBlocked).failures).toContainEqual(
        expect.objectContaining({
          gate: 'G9',
          reason: expect.stringContaining('slogan')
        })
      )
    }
    expect(d.filters).toContainEqual(['tenant_id', tenant])
  })
  it('blocks missing current offer data instead of trusting the old packet', async () => {
    enable()
    m.offers.mockResolvedValue(null)
    await expect(
      enforceCurrentClonePlan(database().client, input())
    ).rejects.toThrow('G9: current approved offers')
  })
  it('requires an explicit choice when multiple offers are approved', async () => {
    enable()
    m.offers.mockResolvedValue({
      maxDiscountPercent: 20,
      codes: [
        { code: 'A', percent: 10 },
        { code: 'B', percent: 20 }
      ]
    })
    await expect(
      enforceCurrentClonePlan(database().client, input())
    ).rejects.toThrow('select one current approved offer')
  })
})
