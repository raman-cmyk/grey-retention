import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import {
  mcpRpc,
  oauthCookie,
  permittedOrigin
} from '@/features/gros/mcp-connection'
import {
  exchangeMcpToken,
  KlaviyoMcpClient,
  mcpAccountId,
  mcpIssuer,
  mcpResource
} from '@/lib/providers/klaviyo/mcp'
import {
  mcpReturnSource,
  mcpReturnUrl,
  oauthReturnCookie
} from '@/features/klaviyo/connections/mcp-state'
export const runtime = 'nodejs'
export const maxDuration = 120
export async function GET(request: NextRequest) {
  let returnTo = mcpReturnSource(request.cookies.get(oauthReturnCookie)?.value)
  const done = (state: string) => {
    const response = NextResponse.redirect(
      mcpReturnUrl(request.url, returnTo, state)
    )
    response.cookies.set(oauthCookie, '', {
      maxAge: 0,
      path: '/api/v1/klaviyo-mcp'
    })
    response.cookies.set(oauthReturnCookie, '', {
      maxAge: 0,
      path: '/api/v1/klaviyo-mcp'
    })
    response.headers.set('cache-control', 'no-store')
    return response
  }
  const ctx = await resolveRequestContext('client')
  if (
    !ctx ||
    ctx.kind !== 'client' ||
    ctx.tenantRole !== 'owner' ||
    !permittedOrigin(request.nextUrl.origin)
  )
    return done('mcp-failed')
  const state = request.nextUrl.searchParams.get('state'),
    cookie = request.cookies.get(oauthCookie)?.value,
    code = request.nextUrl.searchParams.get('code')
  if (
    !state ||
    !cookie ||
    !/^[A-Za-z0-9_-]{43}$/.test(state) ||
    !/^[A-Za-z0-9_-]{43}$/.test(cookie) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(cookie)) ||
    (code !== null && code.length > 5000)
  )
    return done('mcp-failed')
  const issuer = request.nextUrl.searchParams.get('iss')
  if (issuer && issuer !== mcpIssuer) return done('mcp-failed')
  const db = createServiceClient()
  if (!db) return done('mcp-failed')
  try {
    const consumed = await mcpRpc(db)('consume_klaviyo_mcp_oauth', {
      t: ctx.tenantId,
      actor: ctx.userId,
      state_hash: createHash('sha256').update(state).digest('hex')
    })
    const session = z
      .object({
        client_id: z.string(),
        verifier: z.string(),
        redirectUri: z.string().url(),
        account: z.string(),
        generation: z.uuid(),
        returnTo: z.enum(['gros', 'connections']).default('gros')
      })
      .parse(consumed.data)
    returnTo = session.returnTo
    if (new URL(session.redirectUri).origin !== request.nextUrl.origin)
      return done('mcp-failed')
    if (request.nextUrl.searchParams.has('error')) return done('mcp-cancelled')
    if (!code) return done('mcp-failed')
    const tokens = await exchangeMcpToken(
      new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: session.client_id,
        code,
        redirect_uri: session.redirectUri,
        code_verifier: session.verifier,
        resource: mcpResource
      })
    )
    const client = new KlaviyoMcpClient(tokens.access_token)
    const account = mcpAccountId(await client.call('get_account_details', {}))
    if (!account || account !== session.account)
      return done('mcp-account-mismatch')
    const saved = await mcpRpc(db)('save_klaviyo_mcp_connection', {
      t: ctx.tenantId,
      actor: ctx.userId,
      account,
      payload: {
        ...tokens,
        client_id: session.client_id,
        generation: session.generation
      },
      expires: new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    })
    return done(saved.error ? 'mcp-failed' : 'mcp-connected')
  } catch {
    return done('mcp-failed')
  }
}
