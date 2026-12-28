import { NextResponse, type NextRequest } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { permittedOrigin } from '@/features/gros/mcp-connection'
import { signInConfig } from '@/features/shopify/mode'
import {
  shopifyCookiePath,
  shopifyReturnUrl,
  shopifyStateCookie
} from '@/features/shopify/notices'
import { startSignIn } from '@/features/shopify/sign-in'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * SHOPIFY-ACCESS: the owner starts signing in with Shopify. Off until
 * Shopify gives GROS early access (SHOPIFY_SIGN_IN).
 */
export async function GET(request: NextRequest) {
  const ctx = await resolveRequestContext('client')
  if (!ctx || ctx.kind !== 'client')
    return NextResponse.redirect(new URL('/login', request.url))
  if (ctx.tenantRole !== 'owner')
    return NextResponse.json(
      { error: 'Only the workspace owner can connect Shopify.' },
      { status: 403 }
    )
  if (!permittedOrigin(request.nextUrl.origin))
    return NextResponse.json(
      { error: 'Use your configured GROS address to connect.' },
      { status: 400 }
    )
  const back = (notice: string) =>
    NextResponse.redirect(shopifyReturnUrl(request.url, notice))
  const config = process.env.AUTH_MODE === 'demo' ? null : signInConfig()
  const db = createServiceClient()
  if (!config || !db) return back('shopify-not-set-up')
  const start = await startSignIn({
    db,
    config,
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    redirectUri: new URL('/api/v1/shopify/callback', request.url).href
  })
  if ('notice' in start) return back(start.notice)
  const response = NextResponse.redirect(start.url)
  response.cookies.set(shopifyStateCookie, start.state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    maxAge: 600,
    path: shopifyCookiePath
  })
  response.headers.set('cache-control', 'no-store')
  return response
}
