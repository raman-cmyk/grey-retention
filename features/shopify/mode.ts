import 'server-only'

type Env = Record<string, string | undefined>

/**
 * SHOPIFY-ACCESS: whether owners can connect their store. `live` only when
 * the owner's switch SHOPIFY_MODE is exactly `live` (set in Vercel).
 * `sample`: a made-up store, only in the local test app. Anything else is
 * off: nothing is shown and nothing is read.
 */
export function shopifyMode(env: Env = process.env): 'live' | 'sample' | 'off' {
  if (env.SHOPIFY_MODE === 'live') return 'live'
  return env.SHOPIFY_MODE === 'sample' && env.GREY_LOCAL_E2E === '1'
    ? 'sample'
    : 'off'
}

export type SignInConfig = {
  endpoint: string
  /** The app Shopify gave GROS, when it gives one; else GROS registers. */
  clientId: string | null
  clientSecret: string | null
}

/**
 * Signing in with Shopify (its MCP server) needs Shopify's early access:
 * off unless SHOPIFY_SIGN_IN is exactly `on`, with SHOPIFY_MODE=live. The
 * address is Shopify's own, whatever SHOPIFY_MCP_URL says.
 */
export function signInConfig(env: Env = process.env): SignInConfig | null {
  if (shopifyMode(env) !== 'live' || env.SHOPIFY_SIGN_IN !== 'on') return null
  const endpoint = env.SHOPIFY_MCP_URL?.trim() || 'https://mcp.shopify.com/mcp'
  try {
    const url = new URL(endpoint)
    if (
      url.protocol !== 'https:' ||
      url.host !== 'mcp.shopify.com' ||
      url.username ||
      url.password
    )
      return null
  } catch {
    return null
  }
  return {
    endpoint,
    clientId: env.SHOPIFY_MCP_CLIENT_ID?.trim() || null,
    clientSecret: env.SHOPIFY_MCP_CLIENT_SECRET?.trim() || null
  }
}
