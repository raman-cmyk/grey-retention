import { createHash, randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import { permittedOrigin } from '@/features/gros/mcp-connection'
import { metaRpc } from '@/features/meta-ads/connection'
import {
  metaCookiePath,
  metaReturnUrl,
  metaStateCookie
} from '@/features/meta-ads/notices'
import { metaAuthorizeUrl, metaConfig } from '@/lib/providers/meta-ads'

export const runtime = 'nodejs'

/**
 * META-ADS-001: the owner starts connecting the brand's Meta ad account.
 * Sends them to Facebook's sign-in, asking to read ads only.
 */
export async function GET(request: NextRequest) {
  const ctx = await resolveRequestContext('client')
  if (!ctx || ctx.kind !== 'client')
    return NextResponse.redirect(new URL('/login', request.url))
  if (ctx.tenantRole !== 'owner')
    return NextResponse.json(
      { error: 'Only the workspace owner can connect Meta.' },
      { status: 403 }
    )
  if (!permittedOrigin(request.nextUrl.origin))
    return NextResponse.json(
      { error: 'Use your configured GROS address to connect.' },
      { status: 400 }
    )
  const config = process.env.AUTH_MODE === 'demo' ? null : metaConfig()
  if (!config)
    return NextResponse.redirect(metaReturnUrl(request.url, 'meta-not-set-up'))
  const db = createServiceClient()
  if (!db)
    return NextResponse.redirect(metaReturnUrl(request.url, 'meta-failed'))
  const state = randomBytes(32).toString('base64url')
  const saved = await metaRpc(db)('begin_meta_oauth', {
    t: ctx.tenantId,
    actor: ctx.userId,
    state_hash: createHash('sha256').update(state).digest('hex')
  })
  if (saved.error)
    return NextResponse.redirect(metaReturnUrl(request.url, 'meta-failed'))
  const redirectUri = new URL('/api/v1/meta-ads/callback', request.url).href
  const response = NextResponse.redirect(
    metaAuthorizeUrl(config, redirectUri, state)
  )
  response.cookies.set(metaStateCookie, state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    maxAge: 600,
    path: metaCookiePath
  })
  response.headers.set('cache-control', 'no-store')
  return response
}
