import 'server-only'
import { z } from 'zod'
import { readBounded } from './bounded-read'

const protocol = '2025-11-25'
const protocols = ['2025-03-26', '2025-06-18', protocol]

type Message = {
  jsonrpc?: string
  id?: number
  result?: unknown
  error?: unknown
}

const mcpTool = z.object({
  name: z.string().max(160),
  description: z.string().max(20000).optional(),
  inputSchema: z.record(z.string(), z.unknown())
})
export type McpTool = z.infer<typeof mcpTool>
const mcpToolPage = z.object({
  tools: z.array(mcpTool).max(600),
  nextCursor: z.string().max(2000).optional()
})

export type McpToolResult = {
  isError?: boolean
  structuredContent?: unknown
  content?: { type?: string; text?: string }[]
} | null

/**
 * JSON and SSE Streamable HTTP to one fixed MCP address, every answer
 * bounded. Pinned to the 2025-11-25 transport; the server negotiates the
 * version at the start. Which tools may be called is the caller's rule
 * (`KlaviyoMcpClient`, Shopify's sign-in transport), never this class's.
 * Sessions and bearer tokens never reach a browser or a model prompt.
 */
export class McpTransport {
  private session: string | null = null
  private version = protocol
  private nextId = 0
  private initialized = false
  constructor(
    private readonly endpoint: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs = 35_000
  ) {}

  private async send(
    method: string,
    params: unknown,
    notification = false
  ): Promise<unknown> {
    const id = ++this.nextId
    const response = await this.fetcher(this.endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': this.version,
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {})
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        ...(notification ? {} : { id }),
        method,
        params
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
      redirect: 'error',
      cache: 'no-store'
    })
    if (!response.ok)
      throw new Error(
        response.status === 401 ? 'mcp_reconnect_required' : 'mcp_unavailable'
      )
    const session = response.headers.get('mcp-session-id')
    if (session) this.session = session
    if (notification || response.status === 202) {
      await response.body?.cancel()
      return null
    }
    const maxBytes = method === 'tools/list' ? 2097152 : 524288
    let message: Message | undefined
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body?.getReader()
      if (!reader) throw new Error('mcp_invalid_response')
      const decoder = new TextDecoder()
      let buffer = '',
        size = 0
      try {
        while (!message) {
          const next = await reader.read()
          if (next.done) break
          size += next.value.byteLength
          if (size > maxBytes) throw new Error('mcp_response_too_large')
          buffer += decoder.decode(next.value, { stream: true })
          buffer = buffer.replaceAll('\r\n', '\n')
          let end: number
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const event = buffer.slice(0, end)
            buffer = buffer.slice(end + 2)
            const data = event
              .split('\n')
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trimStart())
              .join('\n')
            if (!data) continue
            const value = JSON.parse(data) as Message
            if (value.id === id) {
              message = value
              break
            }
          }
        }
      } finally {
        await reader.cancel()
      }
    } else
      message = JSON.parse(await readBounded(response, maxBytes)) as Message
    if (!message || message.id !== id || message.error)
      throw new Error('mcp_tool_failed')
    return message.result
  }

  private async initialize() {
    if (this.initialized) return
    const result = (await this.send('initialize', {
      protocolVersion: protocol,
      capabilities: {},
      clientInfo: { name: 'gros', version: '1.0.0' }
    })) as { protocolVersion?: string }
    if (result?.protocolVersion && protocols.includes(result.protocolVersion))
      this.version = result.protocolVersion
    else throw new Error('mcp_protocol_unsupported')
    await this.send('notifications/initialized', {}, true)
    this.initialized = true
  }

  /** The server's own tool schemas, only those the caller may use. */
  async tools(allowed: (name: string) => boolean): Promise<McpTool[]> {
    await this.initialize()
    const tools: McpTool[] = []
    let cursor: string | undefined
    for (let page = 0; page < 8; page++) {
      const result = mcpToolPage.parse(
        await this.send('tools/list', cursor ? { cursor } : {})
      )
      tools.push(...result.tools.filter((t) => allowed(t.name)))
      if (!result.nextCursor) return tools
      if (result.nextCursor === cursor) throw new Error('mcp_invalid_cursor')
      cursor = result.nextCursor
    }
    throw new Error('mcp_tool_list_incomplete')
  }

  /** One tool call, as the server answers it (the caller checked the name). */
  async invoke(
    name: string,
    args: Record<string, unknown>
  ): Promise<McpToolResult> {
    await this.initialize()
    return (await this.send('tools/call', {
      name,
      arguments: args
    })) as McpToolResult
  }
}
