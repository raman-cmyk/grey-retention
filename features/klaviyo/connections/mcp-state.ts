import { z } from 'zod'

export const mcpStatusSchema = z.object({
  configured: z.boolean(),
  matched: z.boolean(),
  authorizedAt: z.string().nullable(),
  expiresAt: z.string().nullable()
})
export type McpConnectionStatus = z.infer<typeof mcpStatusSchema>
export const oauthReturnCookie = 'gros-klaviyo-mcp-return'
export const mcpReturnSource = (value: unknown) =>
  value === 'connections' ? 'connections' : 'gros'
export function mcpReturnUrl(origin: string, source: unknown, status: string) {
  const url = new URL(
    mcpReturnSource(source) === 'connections' ? '/settings' : '/gros',
    origin
  )
  url.searchParams.set('connection', status)
  if (mcpReturnSource(source) === 'connections') url.hash = 'connections'
  return url
}
export const mcpConnectionNotices: Record<string, string> = {
  'mcp-connected': 'Klaviyo MCP is authorized for this workspace.',
  'mcp-cancelled':
    'MCP authorization was cancelled. Your existing connections are unchanged.',
  'mcp-failed':
    'Klaviyo MCP could not connect. Try again and choose the same Klaviyo account as your API connection.',
  'mcp-account-mismatch':
    'Choose the same Klaviyo account already connected through your API key, then reconnect MCP.',
  'klaviyo-required': 'Connect a live Klaviyo API key before adding MCP access.'
}
