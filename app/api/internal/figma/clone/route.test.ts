// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ access: vi.fn(), run: vi.fn(), client: {} }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => m.client
}))
vi.mock('@/features/figma-design/runtime', () => ({
  figmaWorkerAccess: m.access
}))
vi.mock('@/features/figma-design/clone-runtime', () => ({
  runCloneRuntime: m.run
}))
import { NextRequest } from 'next/server'
import { POST } from './route'
const request = (body = '{}') =>
  new NextRequest('https://app.test/api/internal/figma/clone', {
    method: 'POST',
    body
  })
describe('GROS Gemini clone worker endpoint', () => {
  beforeEach(() => vi.clearAllMocks())
  it('refuses unauthorized requests before parsing content or calling Gemini', async () => {
    m.access.mockResolvedValue(401)
    expect((await POST(request('invalid'))).status).toBe(401)
    expect(m.run).not.toHaveBeenCalled()
  })
  it('passes a fixed action to the authorized tenant/lease service', async () => {
    m.access.mockResolvedValue(null)
    m.run.mockResolvedValue({ stored: true })
    const input = {
      action: 'analyse',
      job: 'owned',
      lease: 'active',
      sectionId: 's1'
    }
    expect((await POST(request(JSON.stringify(input)))).status).toBe(200)
    expect(m.run).toHaveBeenCalledWith(m.client, input)
  })
  it('bounds private packets and redacts arbitrary provider errors', async () => {
    m.access.mockResolvedValue(null)
    expect((await POST(request('x'.repeat(3800001)))).status).toBe(413)
    m.run.mockRejectedValue(Error('private-source-and-key'))
    const r = await POST(request())
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'clone_stage_not_accepted' })
  })
})
