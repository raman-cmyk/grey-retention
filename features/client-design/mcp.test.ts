// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ auth: vi.fn(), call: vi.fn() }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('./oauth', () => ({
  authenticateClaude: m.auth,
  connectorOrigin: () => 'https://gros.example',
  readConnectorBody: (r: Request) => r.text(),
  resourceMetadataPath: '/.well-known/oauth-protected-resource/api/mcp'
}))
vi.mock('./engine', () => ({
  clientDesignTools: () => ({
    get_pending_jobs: {
      description: 'Designs due to build',
      input: z.object({ window_days: z.number().default(2) }),
      call: m.call
    }
  })
}))
import { handleDesignMcp } from './mcp'
import { DesignToolVisual } from './visual'

beforeEach(() => {
  vi.resetAllMocks()
  m.auth.mockResolvedValue({
    tenant_id: 'one-brand',
    actor_id: 'one-owner',
    id: 'connection'
  })
})
const request = (
  method: string,
  params?: object,
  extra?: Record<string, string>
) =>
  new Request('https://gros.example/api/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer credential',
      ...extra
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 4, method, params })
  })

describe('client design MCP transport', () => {
  it('offers authorization discovery to an unsigned client', async () => {
    m.auth.mockResolvedValueOnce(null)
    const result = await handleDesignMcp(request('tools/list'))
    expect(result.status).toBe(401)
    expect(result.headers.get('www-authenticate')).toContain(
      'https://gros.example/.well-known/oauth-protected-resource/api/mcp'
    )
  })
  it('checks the network origin before accepting credentials', async () => {
    const result = await handleDesignMcp(
      request('tools/list', undefined, { origin: 'https://foreign.example' })
    )
    expect(result.status).toBe(403)
    expect(m.auth).not.toHaveBeenCalled()
  })
  it('accepts the canonical host behind a reverse proxy', async () => {
    const result = await handleDesignMcp(
      new Request('http://127.0.0.1:3000/api/mcp', {
        headers: { Host: 'gros.example' }
      })
    )
    expect(result.status).toBe(405)
    const wrongHost = await handleDesignMcp(
      request('tools/list', undefined, { Host: 'foreign.example' })
    )
    expect(wrongHost.status).toBe(403)
  })
  it('negotiates and calls only declared tools', async () => {
    const hello = await handleDesignMcp(
      request('initialize', { protocolVersion: '2025-11-25' })
    )
    expect(await hello.json()).toMatchObject({
      result: {
        protocolVersion: '2025-11-25',
        capabilities: { tools: {} },
        serverInfo: { name: 'GROS email design', version: '1.6.0' },
        instructions: expect.stringMatching(
          /takes precedence.*use_product_artwork.*saved draft first, then a clean synced photo or cutout.*rejected_asset_ids.*the next existing option before requesting new artwork.*use_product_artwork is missing but generate_product_artwork is listed.*the same reuse and catalog checks.*enabled GROS Gemini tools.*Higgsfield \(Heggs\) only as a last resort.*GROS Gemini is unavailable or failed.*workspace owner must have authorized/s
        )
      }
    })
    const listed = await handleDesignMcp(request('tools/list'))
    expect(await listed.json()).toMatchObject({
      result: {
        tools: [{ name: 'get_pending_jobs', inputSchema: { type: 'object' } }]
      }
    })
    const rejected = await handleDesignMcp(
      request('tools/call', { name: 'toString' })
    )
    expect(await rejected.json()).toMatchObject({ error: { code: -32602 } })
    m.call.mockResolvedValueOnce({ jobs: [{ id: 'fixture' }] })
    const called = await handleDesignMcp(
      request('tools/call', {
        name: 'get_pending_jobs',
        arguments: { window_days: 2 }
      })
    )
    expect(await called.json()).toMatchObject({
      result: { structuredContent: { jobs: [{ id: 'fixture' }] } }
    })
    expect(m.call).toHaveBeenCalledExactlyOnceWith({ window_days: 2 })
  })

  it('places screenshots in native image content without including base64 in the JSON brief', async () => {
    const screenshot = {
      type: 'image' as const,
      mimeType: 'image/jpeg' as const,
      data: 'dmlzdWFs'
    }
    const brief = {
      visual: { width: 375, height: 1600, format: 'full_screenshot' }
    }
    m.call.mockResolvedValueOnce(new DesignToolVisual(brief, [screenshot]))
    const result = await handleDesignMcp(
      request('tools/call', { name: 'get_pending_jobs' })
    )
    expect(await result.json()).toMatchObject({
      result: {
        structuredContent: brief,
        content: [{ type: 'text', text: JSON.stringify(brief) }, screenshot]
      }
    })
  })
})
