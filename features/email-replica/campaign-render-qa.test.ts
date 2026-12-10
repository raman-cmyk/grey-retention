// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ capture: vi.fn(), replicate: vi.fn() }))
vi.mock('./run', () => ({ runCampaignReplica: m.replicate }))
vi.mock('@/features/ai/run', () => ({ runAi: vi.fn() }))
vi.mock('@/features/agents/supabase-stores', () => ({
  SupabaseMemoryStore: class {},
  SupabaseRunLog: class {}
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
import { runReferenceCampaign } from './campaign-worker'
import type { CampaignDb } from './campaign-store'
import type { RenderedLayout } from './rendered-fidelity'

const id = '00000000-0000-4000-8000-000000000001'
const tenant = '00000000-0000-4000-8000-000000000101'
const request = {
  source: 'library',
  id,
  title: 'Campaign',
  brief: 'Own brand replica',
  plannedDate: null
}
const candidate = {
  subject: 'Subject',
  preview: 'Preview',
  limitations: [],
  sections: [1, 2].map((ordinal) => ({
    ordinal,
    purpose: 'Brand section',
    html: '<p>Verified brand content.</p>'
  }))
}
const measured = (width = 600): RenderedLayout => ({
  width,
  height: 1000,
  sections: [1, 2].map((ordinal) => ({
    ordinal,
    x: 0,
    y: (ordinal - 1) * 500,
    width,
    height: 500,
    columns: 1,
    headings: [],
    images: [],
    buttons: [],
    textLength: 60
  }))
})
function setup(attempt = 0) {
  const row = {
    id,
    tenant_id: tenant,
    actor_id: id,
    reference_id: id,
    revision: 1,
    timezone: 'UTC',
    state: 'rendering',
    progress: 'Working',
    error: null,
    draft: {
      subject: 'Subject',
      preview: 'Preview',
      html: '<h1>Own design</h1>',
      links: []
    },
    edits: null,
    checkpoint: {
      replica: { request, attempt, candidate, digest: 'digest' }
    } as Record<string, unknown>,
    send_at: null,
    image_path: null,
    phone_path: null,
    source_path: `${tenant}/${id}/reference.jpg`,
    lease_token: id,
    lease_until: '2099-01-01T00:00:00Z'
  }
  const rpc = vi.fn(async (name: string) => ({
    data: name === 'claim_reference_campaign' ? row : null,
    error: null
  }))
  const upload = vi.fn(async () => ({ error: null }))
  const download = vi.fn(async () => ({
    data: new Blob([JSON.stringify({ digest: 'digest', layout: measured() })]),
    error: null
  }))
  const db = {
    rpc,
    storage: { from: () => ({ upload, download }) }
  } as unknown as CampaignDb
  const saves = () =>
    rpc.mock.calls
      .filter((c) => c[0] === 'save_reference_campaign_progress')
      .map(
        (c) =>
          (c as unknown as [string, { patch: Record<string, unknown> }])[1]
            .patch
      )
  return { row, db, rpc, upload, download, saves }
}
beforeEach(() => {
  vi.clearAllMocks()
  m.capture.mockReset()
  m.capture.mockResolvedValue({ ...measured(), bytes: new Uint8Array([1]) })
})
describe('independent rendered campaign readiness', () => {
  it('accepts measured desktop and phone structure without another model call', async () => {
    const s = setup()
    m.capture
      .mockResolvedValueOnce({ ...measured(), bytes: new Uint8Array([1]) })
      .mockResolvedValueOnce({ ...measured(375), bytes: new Uint8Array([2]) })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'ready',
      checkpoint: { replica: null, quality: { state: 'passed', issues: [] } }
    })
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('queues only the existing bounded correction when measured sections are missing', async () => {
    const s = setup()
    const incomplete = measured()
    incomplete.sections = incomplete.sections!.slice(0, 1)
    m.capture
      .mockResolvedValueOnce({ ...incomplete, bytes: new Uint8Array([1]) })
      .mockResolvedValueOnce({ ...measured(375), bytes: new Uint8Array([2]) })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'repairing',
      draft: null,
      image_path: null,
      phone_path: null,
      checkpoint: {
        replica: { candidate, attempt: 1, inFlight: false },
        quality: { state: 'needs_correction' }
      }
    })
    expect(s.upload).not.toHaveBeenCalled()
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('uses the same correction budget for measured phone overflow', async () => {
    const s = setup()
    m.capture
      .mockResolvedValueOnce({ ...measured(), bytes: new Uint8Array([1]) })
      .mockResolvedValueOnce({
        ...measured(500),
        overflow: true,
        bytes: new Uint8Array([2])
      })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'repairing',
      checkpoint: { replica: { attempt: 1 } }
    })
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('stops after the correction still fails instead of buying another model attempt', async () => {
    const s = setup(1)
    m.capture.mockResolvedValue({
      ...measured(),
      sections: [],
      bytes: new Uint8Array([1])
    })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'failed',
      error: expect.stringContaining('after its correction pass')
    })
    expect(s.upload).not.toHaveBeenCalled()
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('refuses a changed source digest before comparison', async () => {
    const s = setup()
    s.download.mockResolvedValue({
      data: new Blob([
        JSON.stringify({ digest: 'changed', layout: measured() })
      ]),
      error: null
    })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'failed',
      error: expect.stringContaining('reference changed')
    })
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('cannot bypass measured layout checks when a render retry clears the checkpoint', async () => {
    const s = setup()
    s.row.checkpoint = {}
    m.capture.mockResolvedValue({
      ...measured(),
      sections: [],
      bytes: new Uint8Array([1])
    })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'failed',
      checkpoint: { quality: { state: 'needs_correction' } }
    })
    expect(s.upload).not.toHaveBeenCalled()
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('rechecks a valid measured render after checkpoint clearing without using AI', async () => {
    const s = setup()
    s.row.checkpoint = {}
    m.capture
      .mockResolvedValueOnce({ ...measured(), bytes: new Uint8Array([1]) })
      .mockResolvedValueOnce({ ...measured(375), bytes: new Uint8Array([2]) })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'ready',
      checkpoint: { quality: { state: 'passed' } }
    })
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('keeps older captures explicitly unscored instead of inventing geometry', async () => {
    const s = setup()
    s.download.mockResolvedValue({
      data: new Blob([JSON.stringify({ digest: 'digest' })]),
      error: null
    })
    m.capture.mockResolvedValue({
      width: 375,
      height: 1000,
      bytes: new Uint8Array([1])
    })
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'ready',
      checkpoint: { quality: { state: 'unscored' } }
    })
    expect(m.replicate).not.toHaveBeenCalled()
  })
})
