import { sameGrosOrigin } from '@/features/gros/request-origin'
import { after, NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { turnRpc, turnStatusSchema } from '@/features/gros/turn-store'
import { runGrosTurn } from '@/features/gros/worker'
import { logger } from '@/lib/logger'
export const maxDuration = 120
export const runtime = 'nodejs'
const headers = { 'cache-control': 'no-store' }
type Params = { params: Promise<{ id: string }> }
async function status({ params }: Params) {
  const ctx = await resolveRequestContext('client')
  if (!ctx || ctx.kind !== 'client')
    return {
      response: NextResponse.json(
        { error: 'Sign in to continue.' },
        { status: 401, headers }
      )
    }
  const { id } = await params
  if (!z.uuid().safeParse(id).success) {
    if (typeof id !== 'string')
      logger.warn('gros_turn_status_unavailable', { code: 'missing_route_id' })
    return {
      response: NextResponse.json(
        { error: 'Reply not found.' },
        { status: 404, headers }
      )
    }
  }
  const db = await createClient()
  if (!db)
    return {
      response: NextResponse.json(
        { error: 'Connection unavailable.' },
        { status: 503, headers }
      )
    }
  const r = await turnRpc(db)('gros_turn_status', { t: ctx.tenantId, turn: id })
  const parsed = turnStatusSchema.safeParse(r.data)
  if (r.error || !parsed.success) {
    logger.warn('gros_turn_status_unavailable', {
      code: r.error?.code ?? 'invalid_status',
      fields: parsed.success
        ? null
        : parsed.error.issues.map((issue) => issue.path.join('.')).join(',')
    })
    return {
      response: NextResponse.json(
        { error: 'Reply unavailable.' },
        { status: r.error?.code === '42501' ? 404 : 503, headers }
      )
    }
  }
  return { data: parsed.data }
}
export async function GET(_request: NextRequest, params: Params) {
  const r = await status(params)
  return r.response ?? NextResponse.json(r.data, { headers })
}
export async function POST(request: NextRequest, params: Params) {
  // This cookie-authenticated resume endpoint may start metered work.
  if (!sameGrosOrigin(request))
    return NextResponse.json(
      { error: 'Origin refused.' },
      { status: 403, headers }
    )
  const r = await status(params)
  if (r.response) return r.response
  if (r.data?.canResume) {
    const id = r.data.id
    after(async () => {
      const service = createServiceClient()
      if (service) await runGrosTurn(service, id)
    })
  }
  return NextResponse.json(r.data, { headers })
}
