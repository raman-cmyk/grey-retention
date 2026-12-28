import { NextResponse, type NextRequest } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { permittedOrigin } from '@/features/gros/mcp-connection'
import { signInConfig } from '@/features/shopify/mode'
import {
  shopifyCookiePath,
  shopifyReturnUrl,
  shopifyStateCookie
} from '@/features/shopify/notices'
import { finishSignIn } from '@/features/shopify/sign-in'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 60

/** SHOPIFY-ACCESS: Shopify sends the owner back here after signing in. */
export async function GET(request: NextRequest) {
  const done = (notice: string) => {
    const response = NextResponse.redirect(
      shopifyReturnUrl(request.url, notice)
    )
    response.cookies.set(shopifyStateCookie, '', {
      maxAge: 0,
      path: shopifyCookiePath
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
    return done('shopify-failed')
  const config = process.env.AUTH_MODE === 'demo' ? null : signInConfig()
  const db = createServiceClient()
  if (!config || !db) return done('shopify-not-set-up')
  const params = request.nextUrl.searchParams
  return done(
    await finishSignIn({
      db,
      config,
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      state: params.get('state'),
      cookie: request.cookies.get(shopifyStateCookie)?.value ?? null,
      code: params.get('code'),
      issuer: params.get('iss'),
      cancelled: params.has('error')
    })
  )
}
