import 'server-only'
import { McpTransport, type McpToolResult } from '../mcp-transport'
import { isStoreRead } from './documents'
import { ShopifyError } from './errors'
import type { ShopifyStore } from './key-store'

/** The only tool GROS calls: Shopify's read-only query. */
export const signInTool = 'graphql_query'

/**
 * Way 1 (SHOPIFY-ACCESS): the store through Shopify's own MCP server, with
 * the sign-in's access token. The same fixed reads, sent as its read-only
 * `graphql_query`: the page size and cursor go beside the variables, as
 * that tool asks. Shopify calls its tools' shapes unfinished, and gives
 * access on request only, so this is off by default
 * (features/shopify/mode.ts) and not yet tried against Shopify.
 */
export class ShopifySignInStore implements ShopifyStore {
  private readonly transport: McpTransport
  constructor(
    endpoint: string,
    token: string,
    fetcher: typeof fetch = fetch,
    timeoutMs = 10_000
  ) {
    this.transport = new McpTransport(endpoint, token, fetcher, timeoutMs)
  }

  async ask(document: string, variables: Record<string, unknown> = {}) {
    if (!isStoreRead(document)) throw new Error('Only the fixed store reads')
    const { first, after, ...rest } = variables
    let result: McpToolResult
    try {
      result = await this.transport.invoke(signInTool, {
        query: document,
        ...(Object.keys(rest).length ? { variables: rest } : {}),
        ...(typeof first === 'number' ? { first } : {}),
        ...(typeof after === 'string' ? { after } : {})
      })
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      throw new ShopifyError(
        code === 'mcp_reconnect_required' ? 'rejected' : 'unavailable'
      )
    }
    const said = answerOf(result)
    if (result?.isError || !said) {
      const words = JSON.stringify(result ?? '').slice(0, 20_000)
      throw new ShopifyError(
        /THROTTLED|rate.?limit/i.test(words)
          ? 'rate_limited'
          : /ACCESS_DENIED|access scope|not authori[sz]ed/i.test(words)
            ? 'missing_access'
            : 'invalid_response'
      )
    }
    return said
  }
}

/** The query's data: the tool's structured answer, or the JSON in its text. */
function answerOf(result: McpToolResult): object | null {
  const texts = (result?.content ?? []).flatMap((part) => {
    if (part?.type !== 'text' || typeof part.text !== 'string') return []
    // The JSON may stand between lines of advice for a chat model.
    const from = part.text.indexOf('{')
    const to = part.text.lastIndexOf('}')
    if (from < 0 || to < from) return []
    try {
      return [JSON.parse(part.text.slice(from, to + 1)) as unknown]
    } catch {
      return []
    }
  })
  for (const value of [result?.structuredContent, ...texts]) {
    if (!value || typeof value !== 'object') continue
    const { data, errors } = value as { data?: unknown; errors?: unknown }
    if (Array.isArray(errors) && errors.length) return null
    if (data && typeof data === 'object') return data
  }
  return null
}
