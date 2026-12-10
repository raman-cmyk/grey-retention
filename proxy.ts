import { NextResponse, type NextRequest } from 'next/server'
import { refreshAuthSession } from '@/lib/supabase/proxy'

const publicAuthRoutes = new Set([
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/admin/login'
])

function loginPath(pathname: string) {
  if (pathname.startsWith('/admin')) return '/admin/login'
  return '/login'
}

export async function proxy(request: NextRequest) {
  if (
    process.env.AUTH_MODE === 'demo' &&
    process.env.NODE_ENV !== 'production'
  ) {
    return NextResponse.next()
  }

  const refreshed = await refreshAuthSession(request)
  if (
    !refreshed.authenticated &&
    !publicAuthRoutes.has(request.nextUrl.pathname)
  ) {
    const login = new URL(loginPath(request.nextUrl.pathname), request.url)
    // A page opened (not a form sent) is opened again after signing in.
    if (request.method === 'GET' || request.method === 'HEAD')
      login.searchParams.set(
        'next',
        `${request.nextUrl.pathname}${request.nextUrl.search}`
      )
    return NextResponse.redirect(login)
  }
  return refreshed.response
}

export const config = {
  matcher: [
    '/home/:path*',
    '/audiences/:path*',
    '/learned/:path*',
    // The Klaviyo detail pages (UIR-004): read-only pages that dashboard rows
    // open, often in a new tab. Pages full of server actions stay out until
    // the session refresh is proven safe for them in the browser journeys.
    '/campaigns/klaviyo/:path*',
    '/flow-messages/:path*',
    '/flows/:path*',
    '/metrics/:path*',
    '/plan/:path*',
    // UI-RES-b: Results, a read with no server actions.
    '/results/:path*',
    '/library/:path*',
    '/inspiration/:path*',
    '/gros/:path*',
    '/onboarding/:path*',
    '/profile/:path*',
    '/settings/:path*',
    // PICK-107: the person's notifications.
    '/notifications/:path*',
    // UI-BRAND-2: Brand, the Brand book and Brand assets.
    '/brand/:path*',
    // POP-001: the brand's popups (the storefront API under /api stays public).
    '/popups/:path*',
    '/setup/:path*',
    '/admin/:path*'
  ]
}
