import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import { corsHeaders, type Answer } from './public'

/** The service client, for the service-only storefront commands. */
export function storefrontDb() {
  return createServiceClient() as unknown as
    Parameters<typeof import('./public').popupConfig>[0] | null
}

export function respond(answer: Answer) {
  return Response.json(answer.body, {
    status: answer.status,
    headers: corsHeaders(answer.origin)
  })
}

export function preflight(request: Request) {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(request.headers.get('origin'))
  })
}

/** The visitor's address, for the sign-up rate limit only (stored hashed). */
export function clientIp(request: Request) {
  return (
    (request.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  )
}

/** A JSON body of at most 4 KB, or null. */
export async function smallJson(request: Request): Promise<unknown> {
  const text = await request.text()
  if (text.length > 4096) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export const unavailable = () =>
  Response.json(
    { error: 'Unavailable' },
    { status: 503, headers: corsHeaders(null) }
  )
