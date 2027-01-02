// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  auth: vi.fn(),
  own: vi.fn(),
  rpc: vi.fn(),
  after: vi.fn()
}))
vi.mock('next/server', () => ({ after: m.after }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.auth
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => null }))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: async () => null
}))
vi.mock('@/features/gros/work-worker', () => ({
  draftCreationEnabled: () => false
}))
vi.mock('./campaign-worker', () => ({ runReferenceCampaign: vi.fn() }))
vi.mock('./campaign-checks', () => ({
  campaignAudiences: async () => [],
  checkCampaignContent: vi.fn()
}))
vi.mock('./campaign-store', () => ({
  ownReferenceCampaign: m.own,
  campaignRpc: () => m.rpc,
  campaignTable: vi.fn()
}))
import { acceptClientDesign, retryReferenceCampaign } from './campaign-actions'
const id = '00000000-0000-4000-8000-000000000001'
const row = {
  id,
  revision: 1,
  state: 'unknown',
  draft: null,
  edits: null,
  checkpoint: { replica: { inFlight: true } },
  source_path: `${id}/${id}/reference.jpg`,
  image_path: null,
  phone_path: null,
  tenant_id: id,
  reference_id: id,
  timezone: 'UTC'
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AUTH_MODE', 'supabase')
  m.auth.mockResolvedValue({
    kind: 'client',
    tenantRole: 'owner',
    tenantId: id,
    userId: id
  })
  m.own.mockResolvedValue(row)
  m.rpc.mockResolvedValue({ error: null })
})
describe('explicit owner model retry admission', () => {
  it('requeues the same failed connector job through its owner-only command', async () => {
    m.own.mockResolvedValue({
      ...row,
      state: 'failed',
      checkpoint: { referenceEngine: 'client_claude' }
    })
    expect(await retryReferenceCampaign({ id, revision: 1 })).toHaveProperty(
      'campaign'
    )
    expect(m.rpc).toHaveBeenCalledExactlyOnceWith(
      'retry_client_design_campaign',
      { t: id, campaign: id, expected: 1 }
    )
  })
  it('requires explicit acknowledgement before restarting an unknown model attempt', async () => {
    expect(await retryReferenceCampaign({ id, revision: 1 })).toHaveProperty(
      'error'
    )
    expect(m.rpc).not.toHaveBeenCalled()
    expect(m.after).not.toHaveBeenCalled()
  })
  it('queues only the signed-in owner’s saved version after acknowledgement', async () => {
    expect(
      await retryReferenceCampaign({ id, revision: 1, confirmNewAttempt: true })
    ).toHaveProperty('campaign')
    expect(m.rpc).toHaveBeenCalledExactlyOnceWith('retry_reference_campaign', {
      t: id,
      campaign: id,
      expected: 1
    })
    expect(m.after).toHaveBeenCalledOnce()
  })
  it('cannot acknowledge a retry of delivery intent', async () => {
    m.own.mockResolvedValue({
      ...row,
      checkpoint: { ...row.checkpoint, delivery: {} }
    })
    expect(
      await retryReferenceCampaign({ id, revision: 1, confirmNewAttempt: true })
    ).toHaveProperty('error')
    expect(m.rpc).not.toHaveBeenCalled()
  })
})

describe('owner accepts a saved Claude draft', () => {
  const held = {
    ...row,
    state: 'failed',
    error: 'Check the price.',
    draft: { subject: 'Hi', preview: 'There', html: '<p>Hi</p>', links: [] },
    checkpoint: { referenceEngine: 'client_claude' }
  }
  it('accepts a held or unfinished draft at the version on screen', async () => {
    for (const state of ['failed', 'generating']) {
      m.rpc.mockClear()
      m.own.mockResolvedValue({ ...held, state })
      await acceptClientDesign({ id, revision: 1 })
      expect(m.rpc).toHaveBeenCalledExactlyOnceWith('accept_client_design', {
        t: id,
        campaign: id,
        expected: 1
      })
    }
    expect(m.after).not.toHaveBeenCalled()
  })
  it('refuses a stale version, an empty job, another engine and staff', async () => {
    for (const changed of [
      { ...held, revision: 2 },
      { ...held, draft: null },
      { ...held, state: 'scheduled' },
      { ...held, checkpoint: { referenceEngine: 'v9_html' } }
    ]) {
      m.own.mockResolvedValue(changed)
      expect(await acceptClientDesign({ id, revision: 1 })).toHaveProperty(
        'error'
      )
    }
    m.auth.mockResolvedValue({
      kind: 'client',
      tenantRole: 'staff',
      tenantId: id,
      userId: id
    })
    m.own.mockResolvedValue(held)
    expect(await acceptClientDesign({ id, revision: 1 })).toHaveProperty(
      'error'
    )
    expect(m.rpc).not.toHaveBeenCalled()
  })
})
