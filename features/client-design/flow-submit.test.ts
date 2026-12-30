// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: vi.fn()
}))
vi.mock('@/features/brand-footer/data', () => ({
  readFooterBrand: async () => null
}))
vi.mock('./brand-kit', async (original) => ({
  ...(await original<typeof import('./brand-kit')>()),
  readDesignFacts: async () => [],
  readBrandSocials: async () => []
}))
vi.mock('./product-photos', async (original) => ({
  ...(await original<typeof import('./product-photos')>()),
  readClientProductPhotos: async (_d: unknown, _t: unknown, all: unknown[]) =>
    all.map(() => ({ photos: [], variants: [] }))
}))
// The ordinary checks have their own tests: here they pass.
vi.mock('./qa', () => ({
  checkClientDesign: () => ({ issues: [], links: [] })
}))
import { sampleStoreSource } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { clientDesignTools } from './engine'
import type { ClientDesignDb } from './store'
import { visualDigest } from './visual'

const tenant = 'bea58105-bfa1-43f1-ab2c-959d9d9ceed0'
const owner = '49dd3d77-289d-4c46-a74a-be1fd8f1aa38'
const jobId = '4828aef0-7c08-41e1-a1f2-34f4aca2f659'
const lease = 'a8a49bd2-73a1-4767-9fae-0166f6b1f8c1'
const preview = 'the saved preview'
const review = {
  preview_sha256: visualDigest(preview),
  fits_the_moment: 90,
  matches_the_pack: 90,
  hierarchy_and_type: 90,
  spacing_and_details: 90,
  remaining_differences: [],
  images: [],
  content_flags: []
}
// The sample store’s main colour.
const html = '<p style="color:#2f4a3a">Welcome in</p>'
const design = {
  job_id: jobId,
  lease_token: lease,
  version: 1,
  html,
  sections: [
    { id: 'hero', kind: 'live_text' as const, html, link: null, alt: null }
  ],
  asset_ids: [],
  subject: 'Good to have you here',
  preview_text: 'What this store is about'
}
const rpc = vi.fn()

async function submit(
  try_count: number,
  flow_review?: Omit<typeof review, 'content_flags' | 'images'> & {
    content_flags: string[]
    images: unknown[]
  },
  html = design.html,
  lists: Record<string, unknown[]> = {},
  asset_ids: string[] = []
) {
  const store = { ...(await sampleStoreSource.read('fixture')), sample: false }
  vi.mocked(ownStoreSource).mockReturnValue({ read: async () => store })
  const rows: Record<string, unknown> = {
    client_design_jobs: {
      id: jobId,
      campaign_id: jobId,
      tenant_id: tenant,
      type: 'sequence_step',
      worker: owner,
      lease,
      lease_until: '2099-12-28T00:00:00Z',
      status: 'claimed',
      try_count,
      problem: null,
      playbook: { version: 'flow.1', text: '', flow_step: 1, flow_design: 1 }
    },
    reference_campaigns: {
      id: jobId,
      tenant_id: tenant,
      actor_id: owner,
      reference_id: jobId,
      revision: 1,
      timezone: 'UTC',
      state: 'generating',
      progress: 'Queued',
      error: null,
      draft: null,
      edits: null,
      checkpoint: {
        journeyFlow: {
          flow: jobId,
          kind: 'welcome',
          position: 1,
          of: 3,
          waitHours: 0
        }
      },
      send_at: null,
      image_path: null,
      phone_path: null,
      source_path: null,
      lease_token: null,
      lease_until: null
    },
    competitor_emails: { subject: 'Hello' }
  }
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      neq: () => query,
      in: () => query,
      is: () => query,
      gte: () => query,
      order: () => query,
      limit: () => query,
      then: (done: (value: unknown) => unknown) =>
        done({ data: lists[table] ?? [], error: null }),
      maybeSingle: async () => ({ data: rows[table] ?? null, error: null })
    }
    return query
  }
  const storage = {
    from: () => ({
      download: async () => ({ data: new Blob([preview]), error: null })
    })
  }
  await clientDesignTools(
    { from, rpc, storage } as unknown as ClientDesignDb,
    { id: 'connector', tenant_id: tenant, actor_id: owner },
    'https://gros.example'
  ).submit_design.call({
    ...design,
    html,
    asset_ids,
    sections: [{ ...design.sections[0], html }],
    flow_review
  })
  return rpc.mock.calls[0]![1] as {
    p_qa: { passed: boolean; issues: { message: string }[] }
    p_phone: string | null
    p_draft: { html: string }
  }
}
beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: { status: 'saved' }, error: null })
  vi.spyOn(SupabaseOfferSource.prototype, 'offers').mockResolvedValue({
    maxDiscountPercent: 0,
    codes: []
  })
})

describe('submitting a flow email (FLOW-DESIGN-001)', () => {
  it('passes with its own review, without the skill or a reference', async () => {
    const saved = await submit(0, review)
    expect(saved.p_qa).toEqual({ passed: true, issues: [] })
    expect(saved.p_phone).toContain(`${tenant}/${jobId}/claude-preview-`)
  })

  it('asks for the review when it is missing, and still saves the draft', async () => {
    const saved = await submit(0)
    expect(saved.p_qa.passed).toBe(false)
    expect(saved.p_qa.issues[0]!.message).toContain('flow_review')
  })

  it('is not held by a fact Claude points out (FLOW-OFFER-001)', async () => {
    const flagged = { ...review, content_flags: ['The help page is a guess'] }
    expect((await submit(0, flagged)).p_qa.passed).toBe(true)
  })

  it('refuses the design pack’s colours, every time (FLOW-BRAND-001)', async () => {
    for (const time of [0, 1]) {
      rpc.mockClear()
      const saved = await submit(
        time,
        review,
        `${html}<p style="background-color:#fdf0c8">Hi</p>`
      )
      expect(saved.p_qa.issues.map((issue) => issue.message)).toEqual([
        expect.stringContaining('not the store’s')
      ])
    }
  })

  it('puts the store’s own font in by itself (FLOW-NOTES-001)', async () => {
    const pack = `${html}<h1 style="font-family:'Pack Serif',serif">Hi</h1>`
    const saved = await submit(0, review, pack)
    expect(saved.p_qa).toEqual({ passed: true, issues: [] })
    expect(saved.p_draft.html).not.toContain('Pack Serif')
  })

  it('asks once for a better version, then takes it', async () => {
    const weak = { ...review, matches_the_pack: 30 }
    expect((await submit(0, weak)).p_qa.passed).toBe(false)
    rpc.mockClear()
    expect((await submit(1, weak)).p_qa.passed).toBe(true)
  })

  it('asks twice for another background when it was in the last email, then takes it (IMG-REPEAT-001)', async () => {
    const [used, before, other] = [jobId, tenant, owner]
    const barn = {
      path: 'x',
      role: 'lifestyle',
      product_id: null,
      source_url: 'https://cdn.shopify.com/files/barn.jpg'
    }
    const lists = {
      client_design_jobs: [{ id: other, created_at: '2026-12-29' }],
      client_design_submissions: [
        { job_id: other, version: 1, subject: 'Barn', asset_ids: [before] }
      ],
      client_design_assets: [
        { ...barn, id: used, job_id: jobId },
        { ...barn, id: before, job_id: other }
      ],
      // A photo the store uploaded and never used yet.
      assets: [
        {
          id: owner,
          category: 'lifestyle',
          filename: 'porch.jpg',
          storage_path: `${tenant}/porch.jpg`,
          product_id: null,
          media_type: 'image/jpeg',
          classification_source: 'owner'
        }
      ]
    }
    const seen = {
      ...review,
      images: [
        { asset_id: used, inspected_at_render_size: true, promotional_text: [] }
      ]
    }
    for (const [tries, passed] of [
      [0, false],
      [1, false],
      [2, true]
    ] as const) {
      rpc.mockClear()
      const saved = await submit(tries, seen, design.html, lists, [used])
      expect(saved.p_qa.passed).toBe(passed)
      if (!passed)
        expect(saved.p_qa.issues).toMatchObject([
          {
            check: 'repeated_picture',
            allowed: expect.stringContaining('porch.jpg')
          }
        ])
    }
  })
})
