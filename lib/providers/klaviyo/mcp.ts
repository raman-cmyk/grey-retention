import 'server-only'
import { z } from 'zod'
import { readBounded } from '@/lib/providers/bounded-read'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import {
  checkDraftStep,
  draftToolNames,
  mcpReadNames,
  type DraftStep
} from './mcp-policy'

export const mcpIssuer = 'https://mcp.klaviyo.com'
export const mcpResource = mcpIssuer
export const mcpEndpoint = `${mcpIssuer}/mcp?read-only=true`
const protocol = '2025-11-25'
const tokenSchema = z.object({
  access_token: z.string().min(1).max(20000),
  refresh_token: z.string().max(20000).optional(),
  expires_in: z.number().positive().max(31536000),
  token_type: z.string().refine((s) => s.toLowerCase() === 'bearer')
})
export type McpTokens = z.infer<typeof tokenSchema>
export async function exchangeMcpToken(
  body: URLSearchParams,
  fetcher: typeof fetch = fetch
): Promise<McpTokens> {
  const response = await fetcher(`${mcpIssuer}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
    cache: 'no-store'
  })
  if (!response.ok) {
    // Klaviyo's own definite no (RFC 6749), told apart from an outage.
    const refused =
      response.status === 400 &&
      (await readBounded(response, 20000)
        .then((text) => JSON.parse(text)?.error === 'invalid_grant')
        .catch(() => false))
    throw new Error(refused ? 'mcp_grant_refused' : 'mcp_authorization_failed')
  }
  return tokenSchema.parse(JSON.parse(await readBounded(response, 60000)))
}
export async function registerMcpClient(
  redirectUri: string,
  fetcher: typeof fetch = fetch
) {
  const response = await fetcher(`${mcpIssuer}/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'GROS',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    }),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
    cache: 'no-store'
  })
  if (!response.ok) throw new Error('mcp_registration_failed')
  return z
    .object({ client_id: z.string().min(1).max(2000) })
    .parse(JSON.parse(await readBounded(response, 20000)))
}

type Message = {
  jsonrpc?: string
  id?: number
  result?: unknown
  error?: unknown
}
/** JSON and SSE Streamable HTTP, bounded and scoped to the official host.
 * Pinned 2025-11-25 transport; server negotiates the same version at init.
 * Sessions and bearer tokens never reach a browser or a model prompt.
 */
export class KlaviyoMcpClient {
  private session: string | null = null
  private version = protocol
  private nextId = 0
  private initialized = false
  private toolList?: Promise<McpTool[]>
  constructor(
    private token: string,
    private fetcher: typeof fetch = fetch,
    private mode: 'read' | 'draft' = 'read'
  ) {}
  private async send(
    method: string,
    params: unknown,
    notification = false
  ): Promise<unknown> {
    const id = ++this.nextId
    const response = await this.fetcher(
      this.mode === 'draft' ? `${mcpIssuer}/mcp` : mcpEndpoint,
      {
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
        signal: AbortSignal.timeout(35000),
        redirect: 'error',
        cache: 'no-store'
      }
    )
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
    if (
      result?.protocolVersion &&
      ['2025-03-26', '2025-06-18', '2025-11-25'].includes(
        result.protocolVersion
      )
    )
      this.version = result.protocolVersion
    else throw new Error('mcp_protocol_unsupported')
    await this.send('notifications/initialized', {}, true)
    this.initialized = true
  }
  async call(name: string, args: Record<string, unknown>) {
    // Independent allowlist: connecting with broader OAuth never gives the
    // chat a path to sends, deletes, customer exports or arbitrary tools.
    if (!mcpReadNames.includes(name)) throw new Error('mcp_tool_refused')
    return this.invoke(name, args)
  }
  /** Read schemas from this server, rather than guessing a tool's arguments. */
  async tools(): Promise<McpTool[]> {
    return (this.toolList ??= (async () => {
      await this.initialize()
      const tools: McpTool[] = []
      let cursor: string | undefined
      for (let page = 0; page < 8; page++) {
        const result = mcpToolPage.parse(
          await this.send('tools/list', cursor ? { cursor } : {})
        )
        tools.push(
          ...result.tools.filter(
            (t) =>
              mcpReadNames.includes(t.name) ||
              (this.mode === 'draft' &&
                (draftToolNames as readonly string[]).includes(t.name))
          )
        )
        if (!result.nextCursor) return tools
        if (result.nextCursor === cursor) throw new Error('mcp_invalid_cursor')
        cursor = result.nextCursor
      }
      throw new Error('mcp_tool_list_incomplete')
    })())
  }
  /** Only a confirmed leased draft job calls this. The deployment kill switch
   * remains authoritative, even with a broad OAuth token or a fake fetcher. */
  async createDraft(step: DraftStep) {
    const args = checkDraftStep(step)
    if (
      this.mode !== 'draft' ||
      !klaviyoWritesUnlocked() ||
      process.env.KLAVIYO_MODE !== 'live' ||
      process.env.KLAVIYO_DRAFT_PUSH !== 'live'
    )
      throw new Error('mcp_write_locked')
    if (!(await this.tools()).some((t) => t.name === step.tool))
      throw new Error('mcp_tool_unavailable')
    return this.invoke(step.tool, args)
  }
  private async invoke(name: string, args: Record<string, unknown>) {
    await this.initialize()
    const result = (await this.send('tools/call', {
      name,
      arguments: args
    })) as {
      isError?: boolean
      structuredContent?: unknown
      content?: { type?: string; text?: string }[]
    }
    if (result?.isError) throw new Error('mcp_tool_failed')
    if (result?.structuredContent)
      return safeMcpResult(result.structuredContent)
    const text =
      result?.content
        ?.filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('\n') ?? ''
    try {
      return safeMcpResult(JSON.parse(text))
    } catch {
      return {
        text: text
          .replace(/```sql[\s\S]*?```/gi, '[Query omitted]')
          .slice(0, 10000)
      }
    }
  }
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

/** Keep returned analytics caveats, but not internal SQL or customer PII. */
export function safeMcpResult(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(safeMcpResult)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          ![
            'sql',
            'generated_sql',
            'query',
            'email',
            'phone_number',
            'first_name',
            'last_name'
          ].includes(key.toLowerCase())
      )
      .map(([key, item]) => [key, safeMcpResult(item)])
  )
}

/** Account identity, not an arbitrary occurrence of an ID in tool prose. */
export function mcpAccountId(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const obj = value as Record<string, unknown>
  if (obj.type === 'account' && typeof obj.id === 'string') return obj.id
  if (typeof obj.account_id === 'string') return obj.account_id
  if (typeof obj.klaviyo_account_id === 'string') return obj.klaviyo_account_id
  for (const k of ['data', 'account', 'accounts', 'result']) {
    const child = obj[k]
    for (const item of Array.isArray(child) ? child : [child]) {
      const id = mcpAccountId(item)
      if (id) return id
    }
  }
  return null
}
