import 'server-only'
import { z } from 'zod'
import { readBounded } from '@/lib/providers/bounded-read'
import { McpTransport, type McpTool } from '@/lib/providers/mcp-transport'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import {
  checkDraftStep,
  draftToolNames,
  mcpReadNames,
  type DraftStep
} from './mcp-policy'

export type { McpTool }
export const mcpIssuer = 'https://mcp.klaviyo.com'
export const mcpResource = mcpIssuer
export const mcpEndpoint = `${mcpIssuer}/mcp?read-only=true`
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

/** Klaviyo's MCP server through the shared transport (`McpTransport`), scoped
 * to the official host. Sessions and bearer tokens never reach a browser or
 * a model prompt.
 */
export class KlaviyoMcpClient {
  private readonly transport: McpTransport
  private toolList?: Promise<McpTool[]>
  constructor(
    token: string,
    fetcher: typeof fetch = fetch,
    private mode: 'read' | 'draft' = 'read'
  ) {
    this.transport = new McpTransport(
      mode === 'draft' ? `${mcpIssuer}/mcp` : mcpEndpoint,
      token,
      fetcher
    )
  }
  async call(name: string, args: Record<string, unknown>) {
    // Independent allowlist: connecting with broader OAuth never gives the
    // chat a path to sends, deletes, customer exports or arbitrary tools.
    if (!mcpReadNames.includes(name)) throw new Error('mcp_tool_refused')
    return this.invoke(name, args)
  }
  /** Read schemas from this server, rather than guessing a tool's arguments. */
  async tools(): Promise<McpTool[]> {
    return (this.toolList ??= this.transport.tools(
      (name) =>
        mcpReadNames.includes(name) ||
        (this.mode === 'draft' &&
          (draftToolNames as readonly string[]).includes(name))
    ))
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
    const result = await this.transport.invoke(name, args)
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
