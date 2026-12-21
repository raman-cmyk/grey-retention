// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  client: null as unknown,
  claim: vi.fn(),
  prepare: vi.fn(),
  accept: vi.fn(),
  artifact: vi.fn(),
  agentPlan: vi.fn()
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => m.client
}))
vi.mock('@/features/figma-design/agent-plan', () => ({
  acceptAgentPlan: m.agentPlan
}))
vi.mock('@/features/figma-design/artwork-storage', () => ({
  storeNativeArtwork: m.artifact
}))
vi.mock('@/features/figma-design/service', () => ({
  claimNativeDesign: m.claim,
  acceptNativeDesign: m.accept
}))
vi.mock('@/features/email/build/worker', () => ({ runEmailBuilds: vi.fn() }))
vi.mock('@/features/klaviyo/push/live', () => ({ draftPusherFor: vi.fn() }))
vi.mock('@/features/gros/worker', () => ({ runGrosTurn: vi.fn() }))
vi.mock('@/features/email-replica/campaign-worker', () => ({
  runReferenceCampaign: m.prepare
}))
import { NextRequest } from 'next/server'
import { GET, POST } from './route'
const secret = 'f'.repeat(40)
const req = (auth = true, body?: string) =>
  new NextRequest('https://app.test/api/internal/figma', {
    method: body ? 'POST' : 'GET',
    headers: auth ? { authorization: 'Bearer ' + secret } : {},
    ...(body ? { body } : {})
  })
describe('headless Figma worker endpoint', () => {
  it('authenticates a connected agent plan before claiming or delegating it', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    m.client = {}
    const agentPlan = {
      job: '11111111-1111-4111-8111-111111111111',
      document: {}
    }
    expect((await POST(req(false, JSON.stringify({ agentPlan })))).status).toBe(
      401
    )
    expect(m.agentPlan).not.toHaveBeenCalled()
    m.agentPlan.mockResolvedValue({
      id: agentPlan.job,
      lease_token: 'private-lease'
    })
    const response = await POST(req(true, JSON.stringify({ agentPlan })))
    expect(response.status).toBe(200)
    expect(m.agentPlan).toHaveBeenCalledWith(m.client, agentPlan)
    expect(m.claim).not.toHaveBeenCalled()
  })
  it('authenticates artwork uploads and delegates only the nested artifact', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    m.client = {}
    const artifact = { job: '11111111-1111-4111-8111-111111111111' }
    m.artifact.mockResolvedValue({ url: 'https://storage.example/panel' })
    expect((await POST(req(false, JSON.stringify({ artifact })))).status).toBe(
      401
    )
    expect(m.artifact).not.toHaveBeenCalled()
    expect((await POST(req(true, JSON.stringify({ artifact })))).status).toBe(
      200
    )
    expect(m.artifact).toHaveBeenCalledWith(m.client, artifact)
    expect(m.accept).not.toHaveBeenCalled()
  })

  it('lets an authenticated worker prepare the existing owner-requested campaign', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    m.client = {}
    const id = '11111111-1111-4111-8111-111111111111'
    const response = await POST(
      req(true, JSON.stringify({ prepareCampaign: id }))
    )
    expect(response.status).toBe(200)
    expect(m.prepare).toHaveBeenCalledWith(m.client, id)
    expect(m.claim).not.toHaveBeenCalled()
  })
  it('does not prepare a campaign from an unauthenticated request', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    m.client = {}
    expect(
      (
        await POST(
          req(
            false,
            JSON.stringify({
              prepareCampaign: '11111111-1111-4111-8111-111111111111'
            })
          )
        )
      ).status
    ).toBe(401)
    expect(m.prepare).not.toHaveBeenCalled()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
    m.client = null
  })
  it('requires worker authentication before reads or writes', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    m.client = {}
    expect((await GET(req(false))).status).toBe(401)
    expect((await POST(req(false, '{}'))).status).toBe(401)
    expect(m.claim).not.toHaveBeenCalled()
    expect(m.accept).not.toHaveBeenCalled()
  })
  it('does not claim work while the backend is disabled', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', '')
    m.client = {}
    expect((await GET(req())).status).toBe(503)
    expect(m.claim).not.toHaveBeenCalled()
  })
  it('checks Claude access without claiming work or sending a generation request', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-secret')
    m.client = {}
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ id: 'claude-opus-5-5' }))
    const url = 'https://app.test/api/internal/figma?check=claude'
    try {
      expect((await GET(new NextRequest(url))).status).toBe(401)
      expect(fetch).not.toHaveBeenCalled()
      const response = await GET(
        new NextRequest(url, {
          headers: { authorization: 'Bearer ' + secret }
        })
      )
      expect(await response.json()).toEqual({
        ready: true,
        model: 'claude-opus-5-5'
      })
      expect(fetch).toHaveBeenCalledOnce()
      expect(fetch).toHaveBeenCalledWith(
        'https://api.anthropic.com/v1/models/claude-opus-5-5',
        expect.not.objectContaining({ method: 'POST' })
      )
      expect(m.claim).not.toHaveBeenCalled()
    } finally {
      fetch.mockRestore()
    }
  })
  it('returns only the claimed job, uncached', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    m.client = {}
    m.claim.mockResolvedValue({ id: 'claimed' })
    const r = await GET(req())
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(await r.json()).toEqual({ job: { id: 'claimed' } })
  })
  it('rejects malformed callbacks without leaking internal errors', async () => {
    vi.stubEnv('FIGMA_WORKER_SECRET', secret)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    m.client = {}
    m.accept.mockRejectedValue(Error('private credential detail'))
    const r = await POST(req(true, '{}'))
    expect(r.status).toBe(409)
    expect(JSON.stringify(await r.json())).not.toContain('private credential')
  })
})
