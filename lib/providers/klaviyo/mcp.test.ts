// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  KlaviyoMcpClient,
  mcpAccountId,
  mcpEndpoint,
  exchangeMcpToken
} from './mcp'
const reply = (
  id: number,
  result: unknown,
  headers: Record<string, string> = {}
) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    headers: { 'content-type': 'application/json', ...headers }
  })
describe('exchanging a token (ONB-201)', () => {
  const exchange = (answer: () => Promise<Response>) =>
    exchangeMcpToken(new URLSearchParams(), answer as typeof fetch)
  const no = (status: number, body: string) => async () =>
    new Response(body, { status })
  it('names Klaviyo’s definite no', async () => {
    await expect(
      exchange(no(400, '{"error":"invalid_grant"}'))
    ).rejects.toThrow('mcp_grant_refused')
  })
  it.each([
    ['another 400', 400, '{"error":"invalid_request"}'],
    ['a 400 with no answer in it', 400, '<html>Bad request</html>'],
    ['a 400 that says null', 400, 'null'],
    ['a rate limit', 429, '{"error":"invalid_grant"}'],
    ['an outage', 503, '{"error":"invalid_grant"}']
  ])('never takes %s for it', async (_, status, body) => {
    await expect(exchange(no(status, body))).rejects.toThrow(
      'mcp_authorization_failed'
    )
  })
  it('passes a timeout on as it is', async () => {
    await expect(
      exchange(async () => {
        throw new DOMException('slow', 'TimeoutError')
      })
    ).rejects.toMatchObject({ name: 'TimeoutError' })
  })
})
describe('Klaviyo remote MCP', () => {
  it('discovers paginated schemas once and ignores a server-advertised write tool in read mode', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply(1, { protocolVersion: '2025-11-25' }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        reply(3, {
          tools: [
            { name: 'get_flows', inputSchema: { type: 'object' } },
            {
              name: 'send_campaign',
              inputSchema: {},
              annotations: { readOnlyHint: true }
            }
          ],
          nextCursor: 'next-page'
        })
      )
      .mockResolvedValueOnce(
        reply(4, {
          tools: [
            {
              name: 'get_form',
              inputSchema: { properties: { id: { type: 'string' } } }
            }
          ]
        })
      )
    const client = new KlaviyoMcpClient('private-token', fetcher)
    expect((await client.tools()).map((t) => t.name)).toEqual([
      'get_flows',
      'get_form'
    ])
    expect((await client.tools()).map((t) => t.name)).toEqual([
      'get_flows',
      'get_form'
    ])
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(JSON.parse(fetcher.mock.calls[3]![1].body).params).toEqual({
      cursor: 'next-page'
    })
    await expect(client.call('send_campaign', {})).rejects.toThrow('refused')
    expect(fetcher).toHaveBeenCalledTimes(4)
  })
  it('keeps draft mutation behind the deployment lock and explicit draft transport', async () => {
    const fetcher = vi.fn(),
      step = {
        tool: 'create_email_template' as const,
        label: 'New draft',
        argumentsJson: '{"name":"New"}'
      }
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'locked')
    await expect(
      new KlaviyoMcpClient('token', fetcher, 'draft').createDraft(step)
    ).rejects.toThrow('write_locked')
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    vi.stubEnv('KLAVIYO_MODE', 'live')
    vi.stubEnv('KLAVIYO_DRAFT_PUSH', 'live')
    await expect(
      new KlaviyoMcpClient('token', fetcher).createDraft(step)
    ).rejects.toThrow('write_locked')
    expect(fetcher).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
  it('negotiates HTTP, scopes calls to a read-only endpoint and carries the session', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        reply(
          1,
          { protocolVersion: '2025-11-25' },
          { 'mcp-session-id': 'session-one' }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        reply(3, {
          structuredContent: { data: [{ id: 'store-a', type: 'account' }] }
        })
      )
    const result = await new KlaviyoMcpClient('private-token', fetcher).call(
      'get_account_details',
      {}
    )
    expect(mcpAccountId(result)).toBe('store-a')
    for (const [url, init] of fetcher.mock.calls) {
      expect(url).toBe(mcpEndpoint)
      expect(init.headers.authorization).toBe('Bearer private-token')
    }
    expect(fetcher.mock.calls[2]![1].headers['Mcp-Session-Id']).toBe(
      'session-one'
    )
    expect(JSON.stringify(result)).not.toContain('private-token')
  })
  it('reads SSE events across chunks and ignores unrelated notifications', async () => {
    const bytes = new TextEncoder().encode(
      'data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\ndata: {"jsonrpc":"2.0","id":3,"result":{"structuredContent":{"answer":"Ready"}}}\n\n'
    )
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, 55))
        c.enqueue(bytes.slice(55))
        c.close()
      }
    })
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply(1, { protocolVersion: '2025-06-18' }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        new Response(stream, {
          headers: { 'content-type': 'text/event-stream' }
        })
      )
    expect(
      await new KlaviyoMcpClient('token', fetcher).call('get_metrics', {})
    ).toEqual({ answer: 'Ready' })
  })
  it('refuses writes before dispatch and never guesses account identity from prose', async () => {
    const fetcher = vi.fn()
    await expect(
      new KlaviyoMcpClient('token', fetcher).call('send_campaign', {})
    ).rejects.toThrow('mcp_tool_refused')
    expect(fetcher).not.toHaveBeenCalled()
    expect(mcpAccountId({ text: 'Account ID store-a' })).toBeNull()
    expect(
      mcpAccountId({ data: [{ id: 'profile-a', type: 'profile' }] })
    ).toBeNull()
  })
  it('keeps raw OAuth errors out of surfaced failures', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response('private-token', { status: 400 }))
    await expect(
      exchangeMcpToken(new URLSearchParams({ code: 'secret-code' }), fetcher)
    ).rejects.toThrow('mcp_authorization_failed')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
