import { NextResponse, type NextRequest } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import { permittedOrigin } from '@/features/gros/mcp-connection'
import { finishMetaSignIn } from '@/features/meta-ads/sign-in'
import {
  metaCookiePath,
  metaReturnUrl,
  metaStateCookie
} from '@/features/meta-ads/notices'
import { metaClient, metaConfig } from '@/lib/providers/meta-ads'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * META-ADS-001: Facebook sends the owner back here. The token is kept
 * (Vault), and with a single ad account it is chosen at once; with more,
 * Settings asks which one.
 */
export async function GET(request: NextRequest) {
  const done = (notice: string) => {
    const response = NextResponse.redirect(metaReturnUrl(request.url, notice))
    response.cookies.set(metaStateCookie, '', {
      maxAge: 0,
      path: metaCookiePath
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
    return done('meta-failed')
  const config = metaConfig()
  const db = createServiceClient()
  if (!config || !db) return done('meta-not-set-up')
  const params = request.nextUrl.searchParams
  const notice = await finishMetaSignIn({
    db,
    client: metaClient(config),
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    state: params.get('state'),
    cookie: request.cookies.get(metaStateCookie)?.value ?? null,
    code: params.get('code'),
    cancelled: params.has('error'),
    redirectUri: new URL('/api/v1/meta-ads/callback', request.url).href
  })
  return done(notice)
}
