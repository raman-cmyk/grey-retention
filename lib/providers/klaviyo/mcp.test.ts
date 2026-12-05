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
describe('Klaviyo remote MCP', () => {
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
