import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  exchangeMcpToken,
  KlaviyoMcpClient,
  mcpResource
} from '@/lib/providers/klaviyo/mcp'
import type { ChatTool } from './agent-contract'

type McpRpc = (
  fn:
    | 'begin_klaviyo_mcp_oauth'
    | 'consume_klaviyo_mcp_oauth'
    | 'save_klaviyo_mcp_connection'
    | 'read_klaviyo_mcp_connection'
    | 'klaviyo_mcp_status'
    | 'klaviyo_mcp_connection_status'
    | 'disconnect_klaviyo_mcp'
    | 'refuse_klaviyo_mcp',
  args: Record<string, Json | undefined>
) => PromiseLike<{ data: Json | null; error: unknown }>
export const mcpRpc = (db: SupabaseClient<Database>) =>
  db.rpc.bind(db) as unknown as McpRpc
export const oauthCookie = 'gros-klaviyo-mcp-state'
export function permittedOrigin(origin: string) {
  const allowed = [
    'https://grey-retention-app.vercel.app',
    'https://grey-retention.vercel.app'
  ]
  if (process.env.NEXT_PUBLIC_APP_URL)
    try {
      allowed.push(new URL(process.env.NEXT_PUBLIC_APP_URL).origin)
    } catch {}
  if (process.env.NODE_ENV !== 'production')
    allowed.push('http://localhost:3000')
  return allowed.includes(origin)
}
export const mcpPayload = z.object({
  client_id: z.string(),
  generation: z.uuid().optional(),
  access_token: z.string(),
  refresh_token: z.string().optional()
})

export async function connectedMcp(
  db: SupabaseClient<Database>,
  tenant: string,
  mode: 'read' | 'draft' = 'read'
): Promise<KlaviyoMcpClient | null> {
  const r = await mcpRpc(db)('read_klaviyo_mcp_connection', { t: tenant })
  if (r.error || !r.data) return null
  const connection = z
    .object({
      payload: mcpPayload,
      account: z.string(),
      revision: z.number().int(),
      refresh: z.boolean()
    })
    .parse(r.data)
  let tokens = connection.payload
  if (connection.refresh) {
    // ONB-201: a sign-in that cannot renew is recorded, so the owner hears of it.
    const ended = () =>
      mcpRpc(db)('refuse_klaviyo_mcp', {
        t: tenant,
        expected: connection.revision
      })
    if (!tokens.refresh_token) {
      await ended()
      return null
    }
    const fresh = await exchangeMcpToken(
      new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: tokens.client_id,
        refresh_token: tokens.refresh_token,
        resource: mcpResource
      })
    ).catch(async (error: unknown) => {
      if (error instanceof Error && error.message === 'mcp_grant_refused')
        await ended()
      throw error
    })
    tokens = { ...tokens, ...fresh }
    const saved = await mcpRpc(db)('save_klaviyo_mcp_connection', {
      t: tenant,
      actor: null,
      account: connection.account,
      payload: tokens,
      expires: new Date(Date.now() + fresh.expires_in * 1000).toISOString(),
      expected: connection.revision
    })
    if (saved.error) return null
  }
  return new KlaviyoMcpClient(tokens.access_token, fetch, mode)
}

export async function executeMcpRead(
  client: KlaviyoMcpClient,
  tool: ChatTool
): Promise<unknown | null> {
  const available = await client.tools()
  const call = async (name: string, id?: string) => {
    const found = available.find((t) => t.name === name)
    if (!found) return null
    const properties = (found.inputSchema.properties ?? {}) as Record<
      string,
      unknown
    >
    const args: Record<string, unknown> = {}
    if (id) {
      const resource = name.replace(/^get_/, '')
      const key = ['id', `${resource}_id`].find((k) => k in properties)
      if (!key) return null
      args[key] = id
      if (name === 'get_flow' && 'additional_fields_flow' in properties)
        args.additional_fields_flow = ['definition']
    }
    return client.call(name, args)
  }
  switch (tool.name) {
    case 'analytics':
      return tool.question &&
        available.some((t) => t.name === 'ask_analytics_question')
        ? client.call('ask_analytics_question', { question: tool.question })
        : null
    case 'campaigns':
      return call('get_campaigns')
    case 'flows':
      return call('get_flows')
    case 'audiences':
      return {
        lists: await call('get_lists'),
        segments: await call('get_segments')
      }
    case 'metrics':
      return call('get_metrics')
    case 'campaign_detail':
      return tool.id ? call('get_campaign', tool.id) : null
    case 'flow_detail':
      return tool.id ? call('get_flow', tool.id) : null
    default:
      return null
  }
}
