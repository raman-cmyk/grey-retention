// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  auth: vi.fn(),
  own: vi.fn(),
  rpc: vi.fn(),
  service: vi.fn(),
  verified: vi.fn()
}))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: m.auth
}))
const brand = { data: { domain: 'brand.example' } as { domain: string } | null }
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => brand }) })
    })
  })
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('./v9/campaign', () => ({ verifiedV9Draft: m.verified }))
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
import { downloadReferenceCampaign } from './campaign-actions'
import { campaignDownloadName } from './campaign-content'

const id = '00000000-0000-4000-8000-000000000001'
const draft = {
  subject: 'Original subject',
  preview: 'Original preview',
  html: '<html><head><title>Old</title></head><body><div data-replica-preview>Old</div><a href="https://brand.example/p">Shop</a><p>{% unsubscribe %}</p></body></html>',
  links: ['https://brand.example/p']
}
const saved = {
  subject: 'Saved subject',
  preview: 'Saved preview',
  links: [{ from: draft.links[0]!, to: 'https://brand.example/saved' }],
  date: '',
  time: '10:00',
  audience: ''
}
const row = {
  id,
  state: 'ready',
  draft,
  edits: saved,
  tenant_id: id,
  checkpoint: {}
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AUTH_MODE', 'supabase')
  brand.data = { domain: 'brand.example' }
  m.auth.mockResolvedValue({
    kind: 'client',
    tenantRole: 'owner',
    tenantId: id,
    userId: id
  })
  m.own.mockResolvedValue(row)
})

describe('download finished email', () => {
  it('returns Klaviyo-ready HTML with real links, current edits and legal tags', async () => {
    const r = await downloadReferenceCampaign({
      id,
      edits: {
        ...saved,
        subject: 'Your skincare, simpler!',
        links: [{ from: draft.links[0]!, to: 'https://brand.example/now' }]
      }
    })
    if (!('download' in r)) throw new Error(r.error)
    expect(r.download.filename).toBe('your-skincare-simpler.html')
    expect(r.download.html).toContain('href="https://brand.example/now"')
    expect(r.download.html).toContain('{% unsubscribe %}')
    expect(r.download.html).toContain('<title>Your skincare, simpler!</title>')
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('falls back to the saved version when current link edits are invalid', async () => {
    const r = await downloadReferenceCampaign({
      id,
      edits: {
        ...saved,
        links: [{ from: draft.links[0]!, to: 'https://foreign.example/x' }]
      }
    })
    if (!('download' in r)) throw new Error(r.error)
    expect(r.download.html).toContain('href="https://brand.example/saved"')
    expect(r.download.html).not.toContain('foreign.example')
  })
  it('exports only verified v9 content even with saved or unsaved product edits', async () => {
    const checked = { ...row, checkpoint: { referenceEngine: 'v9_html' } }
    m.own.mockResolvedValue(checked)
    const worker = {}
    m.service.mockReturnValue(worker)
    m.verified.mockResolvedValue(draft)
    const result = await downloadReferenceCampaign({
      id,
      edits: { ...saved, subject: 'A different product' }
    })
    expect(result).toEqual({
      download: { filename: 'original-subject.html', html: draft.html }
    })
    expect(m.verified).toHaveBeenCalledWith(worker, checked)
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('refuses v9 export when the catalog no longer matches its product evidence', async () => {
    m.own.mockResolvedValue({
      ...row,
      checkpoint: { referenceEngine: 'v9_html' }
    })
    m.service.mockReturnValue({})
    m.verified.mockRejectedValue(new Error('The catalog price changed.'))
    expect(await downloadReferenceCampaign({ id })).toEqual({
      error: 'The catalog price changed.'
    })
  })
  it('refuses while the design is still being made', async () => {
    m.own.mockResolvedValue({ ...row, state: 'generating' })
    expect(await downloadReferenceCampaign({ id })).toHaveProperty('error')
    m.own.mockResolvedValue({ ...row, draft: null })
    expect(await downloadReferenceCampaign({ id })).toHaveProperty('error')
  })
  it('only lets the workspace owner download', async () => {
    m.auth.mockResolvedValue({
      kind: 'client',
      tenantRole: 'member',
      tenantId: id,
      userId: id
    })
    expect(await downloadReferenceCampaign({ id })).toHaveProperty('error')
    expect(m.own).not.toHaveBeenCalled()
  })
  it('names files safely from any subject', () => {
    expect(campaignDownloadName('20% OFF — today only!')).toBe(
      '20-off-today-only.html'
    )
    expect(campaignDownloadName('🔥🔥')).toBe('email.html')
  })
})
