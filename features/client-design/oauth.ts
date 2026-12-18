import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/service'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { readBounded } from '@/lib/providers/bounded-read'
import { connectorOrigin, isConnectorHost } from './config'
export { connectorOrigin } from './config'
import { designDb, designRpc, type ClientDesignDb } from './store'

export const claudeClientId = 'gros-claude'
const callback = 'https://claude.ai/api/mcp/auth_callback'
const scope = 'design:work'
const consentPath = '/api/client-design/authorize'
export const mcpPath = '/api/mcp'
export const resourceMetadataPath =
  '/.well-known/oauth-protected-resource/api/mcp'
const secret = () => randomBytes(32).toString('base64url')
const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const noStore = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer'
}

export function oauthMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: origin + consentPath,
    token_endpoint: origin + '/api/client-design/token',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [scope, 'offline_access']
  }
}

export function resourceMetadata(origin: string) {
  return {
    resource: origin + mcpPath,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: [scope]
  }
}

const requestSchema = z.object({
  client_id: z.literal(claudeClientId),
  redirect_uri: z.literal(callback),
  response_type: z.literal('code'),
  code_challenge: token,
  code_challenge_method: z.literal('S256'),
  state: z.string().regex(/^[!-~]{1,128}$/),
  scope: z.string().default(scope),
  resource: z.string().optional()
})
function requestFor(values: URLSearchParams, origin: string) {
  if (new Set(values.keys()).size !== values.size) return null
  const parsed = requestSchema.safeParse(Object.fromEntries(values))
  if (!parsed.success) return null
  const request = parsed.data
  if (request.resource && request.resource !== origin + mcpPath) return null
  const scopes = request.scope.split(' ').filter(Boolean)
  if (
    !scopes.includes(scope) ||
    scopes.some((item) => item !== scope && item !== 'offline_access')
  )
    return null
  return request
}
const escaped = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )
const same = (a: string, b: string) =>
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))
const oauthError = (error: string, status = 400) =>
  Response.json({ error }, { status, headers: noStore })

export async function readConnectorBody(request: Request, limit: number) {
  return readBounded(
    new Response(request.body, { headers: request.headers }),
    limit
  )
}

export async function authorizeClaude(request: NextRequest) {
  const origin = connectorOrigin()
  if (!origin || !isConnectorHost(request, origin))
    return oauthError('temporarily_unavailable', 503)
  const isConsent = request.method === 'POST'
  if (isConsent && request.headers.get('origin') !== origin)
    return oauthError('invalid_request', 403)
  let values: URLSearchParams
  try {
    values = isConsent
      ? new URLSearchParams(await readConnectorBody(request, 4096))
      : request.nextUrl.searchParams
  } catch {
    return oauthError('invalid_request')
  }
  const authorization = requestFor(values, origin)
  if (!authorization) return oauthError('invalid_request')
  const user = await resolveRequestContext('client')
  if (!user && !isConsent) {
    const login = new URL('/login', origin)
    login.searchParams.set('next', consentPath + request.nextUrl.search)
    return NextResponse.redirect(login)
  }
  if (
    !user ||
    user.kind !== 'client' ||
    user.tenantRole !== 'owner' ||
    process.env.AUTH_MODE === 'demo'
  )
    return oauthError('access_denied', 403)
  if (!isConsent) {
    const nonce = secret()
    const inputs = Object.entries({ ...authorization, nonce }).flatMap(
      ([name, value]) =>
        value === undefined
          ? []
          : [`<input type="hidden" name="${name}" value="${escaped(value)}">`]
    )
    const response = new NextResponse(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connect Claude to GROS</title><main><h1>Connect Claude to GROS</h1><p>Allow Claude to read design briefs and submit email designs for ${escaped(user.tenantName)}.</p><form method="post" action="${consentPath}">${inputs.join('')}<button name="decision" value="approve">Allow Claude</button> <button name="decision" value="deny">Cancel</button></form></main></html>`,
      {
        headers: {
          ...noStore,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy':
            "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
        }
      }
    )
    response.cookies.set('gros-design-consent', nonce, {
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      path: consentPath,
      maxAge: 300
    })
    return response
  }
  const nonce = values.get('nonce')
  const cookie = request.cookies.get('gros-design-consent')?.value
  const decision = values.get('decision')
  if (
    !nonce ||
    !cookie ||
    !same(nonce, cookie) ||
    !['approve', 'deny'].includes(decision ?? '')
  )
    return oauthError('invalid_request', 403)
  const redirect = new URL(callback)
  redirect.searchParams.set('state', authorization.state)
  if (decision === 'deny') redirect.searchParams.set('error', 'access_denied')
  else {
    const db = createServiceClient()
    if (!db) return oauthError('temporarily_unavailable', 503)
    const code = secret()
    const result = await designDb(db)
      .from('client_design_credentials')
      .insert({
        tenant_id: user.tenantId,
        actor_id: user.userId,
        code_hash: sha(code),
        challenge: authorization.code_challenge
      })
    if (result.error) return oauthError('temporarily_unavailable', 503)
    redirect.searchParams.set('code', code)
  }
  const response = NextResponse.redirect(redirect, {
    status: 303,
    headers: noStore
  })
  response.cookies.set('gros-design-consent', '', {
    path: consentPath,
    maxAge: 0,
    secure: true,
    httpOnly: true,
    sameSite: 'lax'
  })
  return response
}

export async function exchangeClaude(request: Request) {
  const origin = connectorOrigin()
  if (
    !origin ||
    !isConnectorHost(request, origin) ||
    !request.headers
      .get('content-type')
      ?.startsWith('application/x-www-form-urlencoded')
  )
    return oauthError('invalid_request')
  let fields: URLSearchParams
  try {
    fields = new URLSearchParams(await readConnectorBody(request, 4096))
  } catch {
    return oauthError('invalid_request')
  }
  if (new Set(fields.keys()).size !== fields.size)
    return oauthError('invalid_request')
  if (fields.get('client_id') !== claudeClientId)
    return oauthError('invalid_client', 401)
  if (fields.has('resource') && fields.get('resource') !== origin + mcpPath)
    return oauthError('invalid_target')
  const grant = fields.get('grant_type')
  const code = grant === 'authorization_code'
  if (!code && grant !== 'refresh_token')
    return oauthError('unsupported_grant_type')
  const prior = token.safeParse(fields.get(code ? 'code' : 'refresh_token'))
  const verifier = fields.get('code_verifier')
  if (
    !prior.success ||
    (code &&
      (fields.get('redirect_uri') !== callback ||
        !verifier ||
        !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)))
  )
    return oauthError('invalid_grant')
  const db = createServiceClient()
  if (!db) return oauthError('temporarily_unavailable', 503)
  const access = secret(),
    refresh = secret()
  try {
    const accepted = await designRpc(db, 'exchange_client_design_grant', {
      p_kind: code ? 'code' : 'refresh',
      p_prior: sha(prior.data),
      p_challenge: code
        ? createHash('sha256').update(verifier!).digest('base64url')
        : '',
      p_access: sha(access),
      p_refresh: sha(refresh)
    })
    if (!accepted) return oauthError('invalid_grant')
  } catch {
    return oauthError('temporarily_unavailable', 503)
  }
  return Response.json(
    {
      access_token: access,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: 3600,
      scope
    },
    { headers: noStore }
  )
}

export async function authenticateClaude(
  db: ClientDesignDb,
  header: string | null
) {
  const value = token.safeParse(
    /^Bearer ([A-Za-z0-9_-]+)$/i.exec(header ?? '')?.[1]
  )
  if (!value.success) return null
  const credential = await designDb(db)
    .from('client_design_credentials')
    .select('id,tenant_id,actor_id')
    .eq('access_hash', sha(value.data))
    .is('revoked_at', null)
    .gt('access_expires', new Date().toISOString())
    .maybeSingle()
  if (credential.error || !credential.data) return null
  const { tenant_id, actor_id } = credential.data
  const [member, profile, tenant] = await Promise.all([
    db
      .from('tenant_memberships')
      .select('role')
      .eq('tenant_id', tenant_id)
      .eq('profile_id', actor_id)
      .eq('status', 'active')
      .maybeSingle(),
    db.from('profiles').select('status').eq('id', actor_id).maybeSingle(),
    db.from('tenants').select('status').eq('id', tenant_id).maybeSingle()
  ])
  if (
    member.data?.role !== 'owner' ||
    profile.data?.status !== 'active' ||
    tenant.data?.status !== 'active'
  )
    return null
  return credential.data
}
