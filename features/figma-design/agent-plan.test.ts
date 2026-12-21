// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import sharp from 'sharp'
import { referenceRegions } from './clone-images'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ access: vi.fn() }))
vi.mock('./prepare', () => ({ workerBrandContext: m.access }))
import { acceptAgentPlan } from './agent-plan'
import {
  blueprint,
  section,
  image
} from '@/features/email/design-engine/fixtures'
const id = '11111111-1111-4111-8111-111111111111',
  other = '22222222-2222-4222-8222-222222222222',
  url = 'https://brand.example/a.png'
const document = blueprint({
  sections: [section({ items: [image({ src: url })] })]
})
const row = {
  id,
  tenant_id: id,
  actor_id: id,
  consumer_kind: 'reference_campaign',
  consumer_id: id,
  consumer_revision: 1,
  state: 'queued',
  result: null,
  error: null,
  lease_token: null,
  lease_until: null,
  request: {
    intent: 'exact-clone',
    swap: { source: document },
    referenceImage: { base64: 'original' },
    archive: {
      tenantId: id,
      name: 'Example',
      knowledge: {},
      assets: [
        {
          id: 'photo',
          kind: 'product',
          label: 'Product',
          url,
          active: true,
          details: {}
        }
      ]
    }
  }
}
function db(
  record: unknown = row,
  options: { claimChange?: boolean; save?: boolean } = {}
) {
  let updated = false
  const update = vi.fn()
  const filters: unknown[][] = []
  const q = {
    select: () => q,
    eq: (...a: unknown[]) => {
      filters.push(a)
      return q
    },
    gt: (...a: unknown[]) => {
      filters.push(a)
      return q
    },
    update: (v: unknown) => {
      updated = true
      update(v)
      return q
    },
    maybeSingle: async () => ({
      data: updated ? (options.save === false ? null : { id }) : record,
      error: null
    })
  }
  const rpc = vi.fn(
    async (_name: string, args: { planned_document: unknown }) => ({
      data: {
        ...(record as typeof row),
        actor_id: options.claimChange ? other : id,
        request: {
          ...(record as typeof row).request,
          mode: 'document',
          document: args.planned_document,
          planOrigin: 'connected-mcp-agent',
          exactPromptVersion: 'connected-mcp-agent/1'
        },
        state: _name === 'accept_figma_agent_plan' ? 'leased' : 'unknown',
        lease_token: other,
        lease_until: new Date(Date.now() + 600000).toISOString()
      },
      error: null
    })
  )
  return {
    client: {
      from: (table: string) =>
        table === 'figma_clone_settings'
          ? {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null })
                })
              })
            }
          : q,
      rpc
    } as unknown as SupabaseClient<Database>,
    rpc,
    update,
    filters
  }
}
beforeEach(async () => {
  vi.clearAllMocks()
  row.request.referenceImage.base64 = (
    await sharp({
      create: {
        width: 600,
        height: referenceRegions(document).height,
        channels: 3,
        background: '#ffffff'
      }
    })
      .jpeg()
      .toBuffer()
  ).toString('base64')
  m.access.mockResolvedValue({})
})
describe('trusted connected-agent plan intake', () => {
  it('refuses a source-height mismatch before claiming an agent-supplied document', async () => {
    const changed = structuredClone(row)
    changed.request.swap.source.sections[0].height += 165
    const d = db(changed)
    await expect(
      acceptAgentPlan(d.client, { job: id, document })
    ).rejects.toThrow('height_mismatch')
    expect(d.rpc).not.toHaveBeenCalled()
  })
  it('validates and saves only under the claimed tenant/lease, without calling a creative provider', async () => {
    const d = db()
    const result = await acceptAgentPlan(d.client, { job: id, document })
    expect(result.request.planOrigin).toBe('connected-mcp-agent')
    expect((result.request.document as typeof document).sections).toHaveLength(
      1
    )
    expect(d.rpc).toHaveBeenCalledWith(
      'accept_figma_agent_plan',
      expect.objectContaining({ job: id, expected_request: row.request })
    )
    expect(d.update).not.toHaveBeenCalled()
  })
  it.each(['unknown', 'leased', 'ready'])(
    'does not implicitly reconcile a %s job',
    async (state) => {
      const d = db({ ...row, state })
      await expect(
        acceptAgentPlan(d.client, { job: id, document })
      ).rejects.toThrow('unstarted exact')
      expect(d.rpc).not.toHaveBeenCalled()
    }
  )
  it('claims planner-only failures atomically without putting them in the paid model queue', async () => {
    const d = db({
      ...row,
      state: 'unknown',
      error: 'Exact reference planning failed: timeout'
    })
    await acceptAgentPlan(d.client, { job: id, document })
    expect(d.rpc).toHaveBeenCalledWith(
      'accept_figma_agent_plan',
      expect.objectContaining({ job: id })
    )
    expect(d.update).not.toHaveBeenCalled()
  })
  it('rejects changed geometry and foreign imagery before acquiring a lease', async () => {
    for (const changed of [
      { ...document, width: 700 },
      {
        ...document,
        sections: [
          {
            ...document.sections[0],
            items: [image({ src: 'https://foreign.example/x.png' })]
          }
        ]
      }
    ]) {
      const d = db()
      await expect(
        acceptAgentPlan(d.client, { job: id, document: changed })
      ).rejects.toThrow()
      expect(d.rpc).not.toHaveBeenCalled()
    }
  })
  it('requires the original and active actor access before a claim', async () => {
    const d = db({ ...row, request: { ...row.request, referenceImage: null } })
    await expect(
      acceptAgentPlan(d.client, { job: id, document })
    ).rejects.toThrow('Original')
    expect(d.rpc).not.toHaveBeenCalled()
    m.access.mockRejectedValue(Error('inactive_actor'))
    const denied = db()
    await expect(
      acceptAgentPlan(denied.client, { job: id, document })
    ).rejects.toThrow('inactive_actor')
    expect(denied.rpc).not.toHaveBeenCalled()
  })
  it('does not persist another write after the claim changes', async () => {
    const d = db(row, { claimChange: true })
    await expect(
      acceptAgentPlan(d.client, { job: id, document })
    ).rejects.toThrow('mismatch')
    expect(d.update).not.toHaveBeenCalled()
  })
})
