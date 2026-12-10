import { createHash, randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import {
  registerMcpClient,
  mcpIssuer,
  mcpResource
} from '@/lib/providers/klaviyo/mcp'
import {
  mcpRpc,
  oauthCookie,
  permittedOrigin
} from '@/features/gros/mcp-connection'
import {
  mcpReturnSource,
  mcpReturnUrl,
  oauthReturnCookie
} from '@/features/klaviyo/connections/mcp-state'
export const runtime = 'nodejs'
export const maxDuration = 60
export async function GET(request: NextRequest) {
  const returnTo = mcpReturnSource(request.nextUrl.searchParams.get('from'))
  const ctx = await resolveRequestContext('client')
  if (!ctx || ctx.kind !== 'client')
    return NextResponse.redirect(new URL('/login', request.url))
  if (ctx.tenantRole !== 'owner')
    return NextResponse.json(
      { error: 'Only the workspace owner can connect Klaviyo MCP.' },
      { status: 403 }
    )
  if (!permittedOrigin(request.nextUrl.origin))
    return NextResponse.json(
      { error: 'Use your configured GROS address to connect.' },
      { status: 400 }
    )
  const db = createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Connection unavailable.' },
      { status: 503 }
    )
  const [identity, connection] = await Promise.all([
    db
      .from('klaviyo_credentials')
      .select('klaviyo_account_id')
      .eq('tenant_id', ctx.tenantId)
      .eq('status', 'active')
      .maybeSingle(),
    db
      .from('workspace_connections')
      .select('mode,status')
      .eq('tenant_id', ctx.tenantId)
      .eq('provider', 'klaviyo')
      .maybeSingle()
  ])
  if (
    identity.error ||
    !identity.data ||
    connection.error ||
    connection.data?.mode !== 'live' ||
    connection.data.status !== 'connected'
  )
    return NextResponse.redirect(
      mcpReturnUrl(request.url, returnTo, 'klaviyo-required')
    )
  try {
    const redirectUri = new URL(
      '/api/v1/klaviyo-mcp/callback',
      request.url
    ).toString()
    const registration = await registerMcpClient(redirectUri)
    const state = randomBytes(32).toString('base64url'),
      verifier = randomBytes(48).toString('base64url')
    const saved = await mcpRpc(db)('begin_klaviyo_mcp_oauth', {
      t: ctx.tenantId,
      actor: ctx.userId,
      state_hash: createHash('sha256').update(state).digest('hex'),
      payload: {
        client_id: registration.client_id,
        verifier,
        redirectUri,
        account: identity.data.klaviyo_account_id,
        returnTo
      }
    })
    if (saved.error) throw new Error('session_unavailable')
    const url = new URL(`${mcpIssuer}/authorize`)
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: registration.client_id,
      redirect_uri: redirectUri,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: mcpResource
    }).toString()
    const response = NextResponse.redirect(url)
    response.cookies.set(oauthCookie, state, {
      httpOnly: true,
      secure: request.nextUrl.protocol === 'https:',
      sameSite: 'lax',
      maxAge: 600,
      path: '/api/v1/klaviyo-mcp'
    })
    response.cookies.set(oauthReturnCookie, returnTo, {
      httpOnly: true,
      secure: request.nextUrl.protocol === 'https:',
      sameSite: 'lax',
      maxAge: 600,
      path: '/api/v1/klaviyo-mcp'
    })
    response.headers.set('cache-control', 'no-store')
    return response
  } catch {
    return NextResponse.redirect(
      mcpReturnUrl(request.url, returnTo, 'mcp-failed')
    )
  }
}
