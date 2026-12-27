// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  source: vi.fn(),
  original: vi.fn(),
  remote: vi.fn(),
  schedule: vi.fn(),
  revert: vi.fn(),
  client: vi.fn(),
  replicate: vi.fn(),
  capture: vi.fn(),
  preflight: vi.fn(),
  ai: vi.fn(),
  cloneRuntime: vi.fn(),
  v9: vi.fn(),
  createDraft: vi.fn()
}))
vi.mock('@/features/ai/run', () => ({ runAi: m.ai }))
vi.mock('@/features/figma-design/clone-stage-store', () => ({
  readCloneRuntime: m.cloneRuntime
}))
vi.mock('./v9/campaign', () => ({ runV9Campaign: m.v9 }))
vi.mock('./source', () => ({ readReplicaSource: m.source }))
vi.mock('./run', () => ({ runCampaignReplica: m.replicate }))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: m.original
}))
vi.mock('@/features/ai/setup', () => ({
  aiSetup: () => ({ ready: true, provider: 'gemini' }),
  cappedAiEnv: vi.fn()
}))
vi.mock('@/features/agents/supabase-stores', () => ({
  SupabaseMemoryStore: class {},
  SupabaseRunLog: class {}
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
vi.mock('@/features/klaviyo-push/live', () => ({
  liveSource: () => ({ client: m.client })
}))
vi.mock('@/features/klaviyo-push/pusher', () => ({
  liveDraftPusher: () => ({ createDraft: m.createDraft })
}))
vi.mock('@/lib/providers/klaviyo/drafts', () => ({ readDraft: m.remote }))
vi.mock('@/features/gros/work-worker', () => ({
  draftCreationEnabled: () => true
}))
import { runReferenceCampaign } from './campaign-worker'
import type { CampaignDb } from './campaign-store'
import type { ReferenceCampaign } from './campaign-contract'
const id = '00000000-0000-4000-8000-000000000001'
const tenant = '00000000-0000-4000-8000-000000000101'
const request = {
  source: 'library',
  id,
  title: 'Your campaign',
  brief: 'Brand replica',
  plannedDate: null
}
function setup(
  state: ReferenceCampaign['state'],
  checkpoint: Record<string, unknown> = {}
) {
  const row = {
    id,
    tenant_id: tenant,
    actor_id: id,
    reference_id: id,
    revision: 1,
    timezone: 'UTC',
    state,
    progress: 'Working',
    error: null,
    draft: {
      subject: 'Subject',
      preview: 'Preview',
      html: '<h1>Your collection</h1>',
      links: ['https://brand.example/p']
    },
    edits: {
      subject: 'Subject',
      preview: 'Preview',
      links: [
        { from: 'https://brand.example/p', to: 'https://brand.example/p' }
      ],
      date: '2027-04-01',
      time: '10:00',
      audience: 'Engaged90'
    },
    checkpoint,
    send_at: '2027-04-01T10:00:00.000Z',
    image_path: `${tenant}/${id}/design.jpg`,
    phone_path: `${tenant}/${id}/phone.jpg`,
    source_path: `${tenant}/${id}/reference.jpg`,
    lease_token: id,
    lease_until: '2099-04-01T00:00:00Z'
  }
  const rpc = vi.fn(async (name: string) => ({
    data: name === 'claim_reference_campaign' ? row : null,
    error: null
  }))
  const upload = vi.fn(async () => ({ error: null }))
  const download = vi.fn(async () => ({
    data: new Blob([
      JSON.stringify({
        html: '<p>Reference</p>',
        sections: [],
        images: [],
        visualMap: [],
        names: [],
        subject: 'Reference',
        digest: 'digest'
      })
    ]),
    error: null
  }))
  const db = {
    rpc,
    storage: { from: () => ({ upload, download }) }
  } as unknown as CampaignDb
  return {
    db,
    rpc,
    upload,
    row,
    saves: () =>
      rpc.mock.calls
        .filter((c) => c[0] === 'save_reference_campaign_progress')
        .map(
          (c) =>
            (c as unknown as [string, { patch: Record<string, unknown> }])[1]
              .patch
        )
  }
}
beforeEach(() => {
  vi.clearAllMocks()
  m.cloneRuntime.mockResolvedValue(null)
  m.original.mockResolvedValue({ html: '<p>Reference</p>' })
  m.source.mockResolvedValue({
    html: '<p>Full reference</p>',
    images: [{ mediaType: 'image/jpeg', base64: 'aW1hZ2U=' }],
    digest: 'digest'
  })
  m.capture.mockResolvedValue({
    bytes: new Uint8Array([255, 216, 255]),
    width: 375,
    height: 2200
  })
  m.client.mockResolvedValue({ scheduleMessage: m.schedule })
  m.preflight.mockResolvedValue({
    store: { sample: false },
    content: { subject: 'Subject', preview: 'Preview', html: '<h1>Own</h1>' },
    at: '2027-04-01T10:00:00.000Z'
  })
})
describe('durable campaign design and schedule worker', () => {
  it('saves the complete automatically captured reference before generation', async () => {
    const s = setup('capturing')
    await runReferenceCampaign(s.db, id)
    expect(m.source).toHaveBeenCalledWith(
      s.db,
      tenant,
      id,
      expect.objectContaining({ source: 'library', id })
    )
    expect(s.upload).toHaveBeenCalledTimes(2)
    expect(s.saves().at(-1)).toMatchObject({
      state: 'generating',
      source_path: `${tenant}/${id}/reference.jpg`
    })
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('routes a new opted-in campaign to v9 and keeps that engine on resume', async () => {
    const nativeDesign = vi.fn()
    const opts = { colourMode: 'brand', productLabels: {}, verifiedPages: [] }
    m.cloneRuntime.mockResolvedValueOnce({
      referenceOutput: 'v9_html',
      referenceV9: opts
    })
    const first = setup('capturing')
    await runReferenceCampaign(first.db, id, { nativeDesign })
    expect(m.v9).toHaveBeenCalledWith(
      first.db,
      expect.objectContaining({ id, state: 'capturing' }),
      {},
      opts
    )
    m.cloneRuntime.mockResolvedValueOnce({
      referenceOutput: 'v9_html',
      referenceV9: opts
    })
    const saved = setup('generating', {
      referenceEngine: 'v9_html',
      v9: { completed: 3 }
    })
    await runReferenceCampaign(saved.db, id, { nativeDesign })
    expect(m.v9).toHaveBeenLastCalledWith(
      saved.db,
      expect.objectContaining({ id, state: 'generating' }),
      expect.objectContaining({ v9: { completed: 3 } }),
      opts
    )
    expect(nativeDesign).not.toHaveBeenCalled()
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('pins HTML on capture for an opted-in workspace and bypasses Figma', async () => {
    const s = setup('capturing')
    m.cloneRuntime.mockResolvedValue({ referenceOutput: 'claude_html' })
    const nativeDesign = vi.fn()
    await runReferenceCampaign(s.db, id, { nativeDesign })
    expect(nativeDesign).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({
      state: 'generating',
      checkpoint: { replica: { engine: 'claude_html' } }
    })
  })
  it('dispatches Claude once and retains a failed candidate without entering repair', async () => {
    const replica = { request, engine: 'claude_html', digest: 'digest' }
    const s = setup('generating', { replica })
    const design = vi.fn()
    m.replicate.mockImplementationOnce(async (_db, input, context) => {
      expect(s.saves().at(-1)).toMatchObject({
        checkpoint: { replica: { claudeStarted: true, inFlight: true } }
      })
      await context.ai({ request: {} })
      return {
        kind: 'repair',
        progress: {
          ...input.progress,
          inFlight: false,
          issues: ['Use an approved image.']
        }
      }
    })
    await runReferenceCampaign(s.db, id, { design })
    expect(design).not.toHaveBeenCalled()
    expect(m.ai).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        env: expect.objectContaining({ AI_V2_PROVIDER: 'anthropic' })
      })
    )
    expect(s.saves().at(-1)).toMatchObject({
      state: 'failed',
      error: expect.stringContaining('Use an approved image.')
    })
    const retried = setup('generating', {
      replica: { ...replica, claudeStarted: true }
    })
    await runReferenceCampaign(retried.db, id, { design })
    expect(m.ai).toHaveBeenCalledTimes(1)
    expect(retried.saves().at(-1)).toMatchObject({ state: 'failed' })
  })
  it('renders Claude HTML in both sizes without a paid inspection', async () => {
    const s = setup('rendering', {
      replica: { request, engine: 'claude_html' }
    })
    const inspect = vi.fn()
    await runReferenceCampaign(s.db, id, { capture: m.capture, inspect })
    expect(inspect).not.toHaveBeenCalled()
    expect(m.capture).toHaveBeenCalledTimes(2)
    expect(s.saves().at(-1)).toMatchObject({
      state: 'ready',
      image_path: `${tenant}/${id}/design.jpg`,
      phone_path: `${tenant}/${id}/phone.jpg`
    })
  })
  it('does not replay a generation whose outcome is unknown', async () => {
    const s = setup('generating', {
      replica: { request, attempt: 0, inFlight: true }
    })
    await runReferenceCampaign(s.db, id)
    expect(m.replicate).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({ state: 'unknown' })
  })
  it('rechecks reference visibility before resuming a saved design', async () => {
    m.original.mockResolvedValue(null)
    const s = setup('generating', {
      replica: { request, attempt: 0, inFlight: false }
    })
    await runReferenceCampaign(s.db, id)
    expect(m.replicate).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({
      state: 'failed',
      error: expect.stringContaining('no longer available')
    })
  })
  it('persists generation intent before the model call and saves the complete email without a chat', async () => {
    const s = setup('generating', {
      replica: { request, attempt: 0, inFlight: false, digest: 'digest' }
    })
    m.replicate.mockImplementation(async () => {
      expect(s.saves().at(-1)).toMatchObject({
        checkpoint: { replica: { inFlight: true } }
      })
      return {
        kind: 'ready',
        draft: {
          subject: 'Your brand',
          preview: 'Your preview',
          html: '<h1>Your design</h1>',
          links: []
        },
        limitations: []
      }
    })
    await runReferenceCampaign(s.db, id)
    expect(m.replicate).toHaveBeenCalledOnce()
    await m.replicate.mock.calls[0]![2].ai({ purpose: 'plan' })
    expect(m.ai).toHaveBeenCalledWith(
      { purpose: 'plan' },
      expect.objectContaining({ timeoutMs: 240000 })
    )
    expect(s.saves().at(-1)).toMatchObject({
      state: 'rendering',
      draft: { subject: 'Your brand', html: '<h1>Your design</h1>' }
    })
    expect(
      s.rpc.mock.calls.every((call) =>
        [
          'claim_reference_campaign',
          'save_reference_campaign_progress'
        ].includes(call[0])
      )
    ).toBe(true)
  })
  it('records a known failed design response as retryable rather than an unknown charge', async () => {
    const s = setup('generating', {
      replica: { request, attempt: 0, inFlight: false, digest: 'digest' }
    })
    m.replicate.mockResolvedValue({
      kind: 'blocked',
      message: 'The design still needs corrections.'
    })
    await runReferenceCampaign(s.db, id)
    expect(s.saves().at(-1)).toMatchObject({
      state: 'failed',
      checkpoint: { replica: { inFlight: false } }
    })
  })
  it('does not release an uncertain provider timeout as a retryable design failure', async () => {
    const s = setup('generating', {
      replica: { request, attempt: 0, inFlight: false, digest: 'digest' }
    })
    m.replicate.mockResolvedValue({
      kind: 'blocked',
      uncertain: true,
      message: 'The model timed out and was not repeated.'
    })
    await runReferenceCampaign(s.db, id)
    expect(s.saves().at(-1)).toMatchObject({
      state: 'unknown',
      checkpoint: { replica: { inFlight: true } },
      error: expect.stringContaining('not repeated')
    })
    expect(m.replicate).toHaveBeenCalledOnce()
  })
  it.each([
    { billing: 'unknown', uncertain: true, settled: false },
    { billing: 'usage', uncertain: false, settled: true },
    { billing: 'none', uncertain: false, settled: false },
    { uncertain: false }
  ])(
    'does not treat a retry hint as proof of unbilled usage: %j',
    async (evidence) => {
      const s = setup('generating', {
        replica: { request, attempt: 0, inFlight: false, digest: 'digest' }
      })
      m.replicate.mockResolvedValue({
        kind: 'blocked',
        message: 'No complete design was returned.',
        retryAfterSeconds: 10,
        ...evidence
      })
      await runReferenceCampaign(s.db, id)
      const saved = s.saves().at(-1)!
      expect(saved.available_at).toBeUndefined()
      expect(
        (saved.checkpoint as Record<string, unknown>).providerRetries
      ).toBeUndefined()
      expect(m.replicate).toHaveBeenCalledOnce()
    }
  )
  it('saves backoff after a confirmed overload and releases the lease without replaying within the claim', async () => {
    const s = setup('generating', {
      replica: { request, attempt: 0, inFlight: false, digest: 'digest' }
    })
    m.replicate.mockResolvedValue({
      kind: 'blocked',
      uncertain: false,
      billing: 'none',
      settled: true,
      retryAfterSeconds: 29,
      message: 'Busy'
    })
    const before = Date.now()
    await runReferenceCampaign(s.db, id)
    const saved = s.saves().at(-1)!
    expect(saved).toMatchObject({
      checkpoint: { providerRetries: 1, replica: { inFlight: false } },
      progress: expect.stringContaining('Retrying shortly')
    })
    expect(Date.parse(saved.available_at as string)).toBeGreaterThanOrEqual(
      before + 29000
    )
    expect(m.replicate).toHaveBeenCalledOnce()
  })
  it('stops after two overload retries and keeps the original capture available', async () => {
    const s = setup('generating', {
      providerRetries: 2,
      replica: { request, attempt: 0, inFlight: false, digest: 'digest' }
    })
    m.replicate.mockResolvedValue({
      kind: 'blocked',
      uncertain: false,
      billing: 'none',
      settled: true,
      retryAfterSeconds: 10,
      message: 'Busy'
    })
    await runReferenceCampaign(s.db, id)
    expect(s.saves().at(-1)).toMatchObject({
      state: 'failed',
      error: expect.stringContaining('try again shortly'),
      checkpoint: { providerRetries: 2, replica: { inFlight: false } }
    })
    expect(m.source).not.toHaveBeenCalled()
    expect(m.replicate).toHaveBeenCalledOnce()
  })
  it('renders desktop and phone previews from the saved design without repeating the model', async () => {
    const s = setup('rendering')
    await runReferenceCampaign(s.db, id, { capture: m.capture })
    expect(m.capture).toHaveBeenCalledTimes(2)
    expect(m.capture.mock.calls[1]![1]).toBe(375)
    expect(m.replicate).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({
      state: 'ready',
      image_path: `${tenant}/${id}/design.jpg`,
      phone_path: `${tenant}/${id}/phone.jpg`
    })
  })
  it('PHOTO-TAG-001: inspects the phone version and sends what it finds to the one correction', async () => {
    const candidate = {
      subject: 'Subject',
      preview: 'Preview',
      limitations: [],
      sections: [{ ordinal: 1, purpose: 'Hero', html: '<h1>Own</h1>' }]
    }
    const s = setup('rendering', {
      replica: {
        request,
        attempt: 0,
        inFlight: false,
        digest: 'digest',
        candidate
      }
    })
    const inspect = vi.fn(async () => ({
      state: 'needs_correction' as const,
      issues: [
        'Section 1: Design inspector, rendered phone version (cut off text): Labels are cut off. Fix: Use a cut-out.'
      ]
    }))
    await runReferenceCampaign(s.db, id, { capture: m.capture, inspect })
    expect(m.capture.mock.calls[1]).toEqual([
      expect.any(String),
      375,
      { tiles: true }
    ])
    expect(inspect).toHaveBeenCalledOnce()
    expect(s.saves().at(-1)).toMatchObject({
      state: 'repairing',
      checkpoint: {
        inspection: { attempt: 0, inFlight: false, state: 'needs_correction' },
        replica: {
          attempt: 1,
          issues: [expect.stringContaining('Labels are cut off')]
        }
      }
    })
  })
  it('PHOTO-TAG-001: after the correction, what the inspector still sees is shown with the design', async () => {
    const candidate = {
      subject: 'Subject',
      preview: 'Preview',
      limitations: [],
      sections: [{ ordinal: 1, purpose: 'Hero', html: '<h1>Own</h1>' }]
    }
    const s = setup('rendering', {
      replica: {
        request,
        attempt: 1,
        inFlight: false,
        digest: 'digest',
        candidate
      }
    })
    const inspect = vi.fn(async () => ({
      state: 'needs_correction' as const,
      issues: [
        'Section 1: Design inspector, rendered phone version (layout): A gap. Fix: Tighten it.'
      ]
    }))
    await runReferenceCampaign(s.db, id, { capture: m.capture, inspect })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'ready',
      checkpoint: {
        limitations: [expect.stringContaining('Still noticed on the phone')]
      }
    })
  })
  it('PHOTO-TAG-001: never repeats an inspection that was interrupted mid-call', async () => {
    const s = setup('rendering', { inspection: { attempt: 1, inFlight: true } })
    const inspect = vi.fn()
    await runReferenceCampaign(s.db, id, { capture: m.capture, inspect })
    expect(inspect).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({ state: 'ready' })
  })
  it('hands a Claude draft back for approval when a send check stops it', async () => {
    m.preflight.mockRejectedValue(
      new Error('Another campaign already sends on that date.')
    )
    const claude = setup('pushing', {
      referenceEngine: 'client_claude',
      delivery: { audienceId: 'Old', campaignId: null }
    })
    await runReferenceCampaign(claude.db, id, { preflight: m.preflight })
    expect(claude.saves().at(-1)).toMatchObject({
      state: 'ready',
      error: 'Another campaign already sends on that date.',
      checkpoint: { delivery: { audienceId: 'Old' } }
    })
    const other = setup('pushing')
    await runReferenceCampaign(other.db, id, { preflight: m.preflight })
    expect(other.saves().at(-1)).toMatchObject({ state: 'failed' })
  })
  it('lets the owner pick another audience after Klaviyo refuses a Claude draft', async () => {
    m.preflight.mockResolvedValue({
      store: { sample: false },
      content: { subject: 'S', preview: 'P', html: '<p>x</p>' }
    })
    m.createDraft.mockResolvedValueOnce({ ok: false, code: 'rejected' })
    const s = setup('pushing', {
      referenceEngine: 'client_claude',
      delivery: { audienceId: 'Old', campaignId: null }
    })
    await runReferenceCampaign(s.db, id, { preflight: m.preflight })
    expect(s.saves().at(-1)).toMatchObject({
      state: 'ready',
      checkpoint: { delivery: { audienceId: null } }
    })
  })
  it('never declares success from the scheduling POST alone', async () => {
    const s = setup('scheduling', {
      delivery: { campaignId: 'Campaign1', messageId: 'Message1' }
    })
    m.remote.mockResolvedValue({ status: 'draft', campaignId: 'Campaign1' })
    m.schedule.mockResolvedValue({
      data: { type: 'campaign-message-schedule' }
    })
    await runReferenceCampaign(s.db, id, { preflight: m.preflight })
    expect(m.schedule).toHaveBeenCalledExactlyOnceWith(
      'Message1',
      '2027-04-01T10:00:00.000Z'
    )
    expect(s.saves().at(-1)).not.toHaveProperty('state', 'scheduled')
    expect(
      s
        .saves()
        .some(
          (p) =>
            (p.checkpoint as { scheduleStarted?: boolean })?.scheduleStarted
        )
    ).toBe(true)
  })
  it('does not replay a schedule if the previous answer was lost', async () => {
    const s = setup('scheduling', {
      delivery: { campaignId: 'Campaign1', messageId: 'Message1' },
      scheduleStarted: true,
      scheduleChecks: 6
    })
    m.remote.mockResolvedValue({ status: 'draft', campaignId: 'Campaign1' })
    await runReferenceCampaign(s.db, id)
    expect(m.schedule).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({ state: 'unknown' })
  })
  it('requires exact Klaviyo identity, state and send time to report scheduled', async () => {
    const s = setup('scheduling', {
      delivery: { campaignId: 'Campaign1', messageId: 'Message1' },
      scheduleStarted: true,
      scheduleChecks: 6
    })
    m.remote.mockResolvedValue({
      status: 'scheduled',
      campaignId: 'Campaign1',
      sendTime: '2027-04-01T10:00:00.000Z'
    })
    await runReferenceCampaign(s.db, id)
    expect(s.saves().at(-1)).toMatchObject({ state: 'scheduled' })
    expect(m.schedule).not.toHaveBeenCalled()
  })
})

describe('Designer v2 steps in the campaign worker (DES-V2-001)', () => {
  const measured = {
    html: '<p>Reference</p>',
    sections: [{ ordinal: 1, html: '<p>Hero</p>' }],
    layout: {
      width: 600,
      height: 400,
      sections: [{ ordinal: 1, x: 0, y: 0, width: 600, height: 400 }]
    },
    images: [{ mediaType: 'image/jpeg', base64: 'aW1hZ2U=' }],
    visualMap: [],
    names: [],
    subject: 'Reference',
    digest: 'digest'
  }
  const withMeasured = (s: ReturnType<typeof setup>) => {
    const download = vi.fn(async () => ({
      data: new Blob([JSON.stringify(measured)]),
      error: null
    }))
    ;(s.db as unknown as { storage: unknown }).storage = {
      from: () => ({ upload: s.upload, download })
    }
    return s
  }
  const shots = { sheet: vi.fn(), crops: vi.fn() }
  const planProgress = {
    request,
    attempt: 0,
    inFlight: false,
    digest: 'digest',
    candidate: null,
    issues: [],
    designer: null
  }

  it('saves the plan, marks the step in flight first and keeps generating', async () => {
    const s = withMeasured(setup('generating', { replica: planProgress }))
    const plan = {
      subject: 'S',
      preview: 'P',
      look: {
        headingPx: 32,
        bodyPx: 16,
        button: 'solid',
        corners: 8,
        notes: ''
      },
      sections: [
        {
          ordinal: 1,
          purpose: 'Hero',
          build: 'custom',
          block: null,
          content: 'c',
          swap: '',
          photos: [],
          products: [],
          background: null
        }
      ],
      limitations: []
    }
    const design = vi.fn(async (_db, input) => {
      // The step is saved as in flight before any model call.
      expect(s.saves().at(-1)!.checkpoint).toMatchObject({
        replica: { inFlight: true }
      })
      return {
        kind: 'continue' as const,
        progress: {
          ...input.progress,
          inFlight: false,
          designer: {
            plan,
            built: [],
            retries: [],
            failed: [],
            shortened: [],
            photos: []
          }
        },
        message: 'Plan ready: building 1 sections'
      }
    })
    await runReferenceCampaign(s.db, id, { design, shots })
    expect(design).toHaveBeenCalledTimes(1)
    expect(
      (
        design.mock.calls[0] as unknown as [
          unknown,
          unknown,
          { shots: unknown }
        ]
      )[2].shots
    ).toBe(shots)
    expect(m.replicate).not.toHaveBeenCalled()
    expect(s.saves()[0]).toMatchObject({
      progress: 'Planning your email section by section'
    })
    const last = s.saves().at(-1)!
    expect(last).toMatchObject({
      progress: 'Plan ready: building 1 sections',
      // Real progress starts the claim count again.
      progressMade: true
    })
    expect(last.state).toBeUndefined()
    expect(last.checkpoint).toMatchObject({ replica: { inFlight: false } })
  })

  it('waits and counts the retry when a section call is turned away unbilled', async () => {
    const s = withMeasured(setup('generating', { replica: planProgress }))
    const design = vi.fn(async (_db, input) => ({
      kind: 'continue' as const,
      progress: { ...input.progress, inFlight: false },
      message: 'The design model is busy. Retrying shortly…',
      retryAfterSeconds: 30
    }))
    await runReferenceCampaign(s.db, id, { design, shots })
    const last = s.saves().at(-1)!
    expect(Date.parse(last.available_at as string)).toBeGreaterThan(
      Date.now() + 20000
    )
    expect(last.checkpoint).toMatchObject({ providerRetries: 1 })
    expect(last.progressMade).toBeUndefined()
  })

  it('keeps the built sections when a step stops, so a retry continues from them', async () => {
    const s = withMeasured(setup('generating', { replica: planProgress }))
    const kept = {
      ...planProgress,
      request: { ...request, source: 'library' as const },
      digest: 'digest',
      storeDigest: 'store'
    }
    const design = vi.fn(async () => ({
      kind: 'blocked' as const,
      message: 'Section 2 could not be built after two tries.',
      progress: kept
    }))
    await runReferenceCampaign(s.db, id, { design, shots })
    const last = s.saves().at(-1)!
    expect(last).toMatchObject({ state: 'failed' })
    expect(last.checkpoint).toMatchObject({
      replica: { storeDigest: 'store', inFlight: false }
    })
  })

  it('keeps the built sections in flight when a step result is unknown', async () => {
    const s = withMeasured(setup('generating', { replica: planProgress }))
    const kept = {
      ...planProgress,
      request: { ...request, source: 'library' as const },
      storeDigest: 'store'
    }
    const design = vi.fn(async () => ({
      kind: 'blocked' as const,
      uncertain: true,
      message: 'The design model did not return a confirmed result.',
      progress: kept
    }))
    await runReferenceCampaign(s.db, id, { design, shots })
    const last = s.saves().at(-1)!
    expect(last).toMatchObject({ state: 'unknown' })
    expect(last.checkpoint).toMatchObject({
      replica: { storeDigest: 'store', inFlight: true }
    })
  })

  it('stops after two busy retries', async () => {
    const s = withMeasured(
      setup('generating', { replica: planProgress, providerRetries: 2 })
    )
    const design = vi.fn(async (_db, input) => ({
      kind: 'continue' as const,
      progress: { ...input.progress, inFlight: false },
      message: 'busy',
      retryAfterSeconds: 30
    }))
    await runReferenceCampaign(s.db, id, { design, shots })
    expect(s.saves().at(-1)).toMatchObject({ state: 'failed' })
  })

  it('renders the finished design like a one-call design', async () => {
    const s = withMeasured(setup('generating', { replica: planProgress }))
    const draft = {
      subject: 'S',
      preview: 'P',
      html: '<h1>Own</h1>',
      links: []
    }
    const design = vi.fn(async (_db, input) => ({
      kind: 'ready' as const,
      output: {} as never,
      design: draft,
      limitations: ['note'],
      progress: { ...input.progress, inFlight: false }
    }))
    await runReferenceCampaign(s.db, id, { design, shots })
    expect(s.saves().at(-1)).toMatchObject({ state: 'rendering', draft })
  })

  it('keeps the one-call correction for a saved candidate', async () => {
    const s = withMeasured(
      setup('repairing', {
        replica: {
          ...planProgress,
          attempt: 1,
          candidate: {
            subject: 'S',
            preview: 'P',
            sections: [{ ordinal: 1, purpose: 'Hero', html: '<p>x</p>' }],
            limitations: []
          },
          issues: ['Section 1: Fix it.']
        }
      })
    )
    const design = vi.fn()
    m.replicate.mockResolvedValue({
      kind: 'blocked',
      message: 'The replica still needs changes.'
    })
    await runReferenceCampaign(s.db, id, { design, shots })
    expect(design).not.toHaveBeenCalled()
    expect(m.replicate).toHaveBeenCalledTimes(1)
  })
})

describe('provider-confirmed campaign pullback', () => {
  const delivery = { campaignId: 'C01', messageId: 'M01' }
  it('persists intent before one revert call and does not unlock on the response alone', async () => {
    const s = setup('pulling_back', { delivery })
    m.client.mockResolvedValue({ revertCampaign: m.revert })
    m.remote.mockResolvedValue({ status: 'scheduled', campaignId: 'C01' })
    await runReferenceCampaign(s.db, id)
    expect(m.revert).toHaveBeenCalledWith('C01')
    expect(s.saves()[0]).toMatchObject({
      checkpoint: { pullbackStarted: true }
    })
    expect(
      s.rpc.mock.calls.some(([name]) => name === 'finish_reference_pullback')
    ).toBe(false)
  })
  it('reconciles an interrupted request without issuing another revert', async () => {
    const s = setup('pulling_back', { delivery, pullbackStarted: true })
    m.client.mockResolvedValue({ revertCampaign: m.revert })
    m.remote.mockResolvedValue({ status: 'scheduled', campaignId: 'C01' })
    await runReferenceCampaign(s.db, id)
    expect(m.revert).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({
      checkpoint: { pullbackChecks: 1 }
    })
  })
  it('unlocks only after a DRAFT read of the exact saved campaign', async () => {
    const s = setup('pulling_back', { delivery, pullbackStarted: true })
    m.client.mockResolvedValue({ revertCampaign: m.revert })
    m.remote.mockResolvedValue({ status: 'draft', campaignId: 'C01' })
    await runReferenceCampaign(s.db, id)
    expect(s.rpc).toHaveBeenCalledWith('finish_reference_pullback', {
      campaign: id,
      lease: id,
      remote_campaign: 'C01',
      remote_message: 'M01'
    })
    expect(m.revert).not.toHaveBeenCalled()
  })
  it.each(['sending', 'sent', 'cancelled'])(
    'refuses editing when the provider reports %s',
    async (status) => {
      const s = setup('pulling_back', { delivery })
      m.client.mockResolvedValue({ revertCampaign: m.revert })
      m.remote.mockResolvedValue({ status, campaignId: 'C01' })
      await runReferenceCampaign(s.db, id)
      expect(m.revert).not.toHaveBeenCalled()
      expect(s.saves().at(-1)).toMatchObject({ state: 'unknown' })
    }
  )
  it('keeps unknown outcomes locked and bounds read-back attempts', async () => {
    const s = setup('pulling_back', {
      delivery,
      pullbackStarted: true,
      pullbackChecks: 5
    })
    m.client.mockResolvedValue({ revertCampaign: m.revert })
    m.remote.mockResolvedValue({ status: 'scheduled', campaignId: 'C01' })
    await runReferenceCampaign(s.db, id)
    expect(m.revert).not.toHaveBeenCalled()
    expect(s.saves().at(-1)).toMatchObject({ state: 'unknown' })
  })
})

describe('Figma-first clone routing', () => {
  it('passes the saved brief, exact products and offer time for a campaign setup', async () => {
    const x = setup('capturing', {
      setup: {
        id,
        title: 'Spring launch',
        brief: 'Introduce the spring collection.',
        goal: 'Show the first product.',
        products: [{ id: 'selected-product', title: 'Spring product' }],
        date: '2027-04-01',
        time: '09:45',
        offer: { id: 'offer', code: 'SPRING10', percent: 10 },
        audience: { id: 'engaged', label: 'Engaged' }
      }
    })
    x.row.edits = null!
    x.row.timezone = 'America/New_York'
    const nativeDesign = vi.fn(async () => ({
      kind: 'waiting' as const,
      job: id,
      message: 'Designing in Figma'
    }))
    await runReferenceCampaign(x.db, id, { nativeDesign })
    expect(nativeDesign).toHaveBeenCalledWith(
      x.db,
      expect.objectContaining({ id, revision: 1 }),
      expect.objectContaining({
        sendAt: '2027-04-01T13:45:00.000Z',
        campaignSetup: {
          brief: 'Introduce the spring collection.',
          goal: 'Show the first product.',
          productIds: ['selected-product'],
          offerCode: 'SPRING10'
        }
      })
    )
  })
  it('queues a native design without capture, Gemini or legacy replica calls', async () => {
    const x = setup('capturing'),
      nativeDesign = vi.fn(async () => ({
        kind: 'waiting' as const,
        job: id,
        message: 'Designing in Figma'
      }))
    await runReferenceCampaign(x.db, id, { nativeDesign })
    expect(nativeDesign).toHaveBeenCalledWith(
      x.db,
      expect.objectContaining({
        kind: 'reference_campaign',
        tenantId: tenant,
        id
      }),
      expect.objectContaining({ referenceId: id })
    )
    expect(x.saves().some((p) => p.progress === 'Designing in Figma')).toBe(
      true
    )
    expect(m.source).not.toHaveBeenCalled()
    expect(m.ai).not.toHaveBeenCalled()
    expect(m.replicate).not.toHaveBeenCalled()
  })
  it('blocks on a failed native job without falling back to a paid designer', async () => {
    const x = setup('capturing'),
      nativeDesign = vi.fn(async () => ({
        kind: 'blocked' as const,
        message: 'Figma needs reconciliation'
      }))
    await runReferenceCampaign(x.db, id, { nativeDesign })
    expect(x.saves().some((p) => p.state === 'failed')).toBe(true)
    expect(m.source).not.toHaveBeenCalled()
    expect(m.ai).not.toHaveBeenCalled()
  })
})
