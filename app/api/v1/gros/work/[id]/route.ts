import { sameGrosOrigin } from '@/features/gros/request-origin'
import { after, NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { workRpc, workRecordSchema } from '@/features/gros/work-store'
import { runGrosWork } from '@/features/gros/work-worker'
export const maxDuration = 120
const headers = { 'cache-control': 'no-store' }
type Params = { params: Promise<{ id: string }> }
async function read({ params }: Params) {
  const ctx = await resolveRequestContext('client')
  if (!ctx || ctx.kind !== 'client')
    return {
      response: NextResponse.json(
        { error: 'Sign in to continue.' },
        { status: 401, headers }
      )
    }
  const { id } = await params
  if (!z.uuid().safeParse(id).success)
    return {
      response: NextResponse.json(
        { error: 'Work not found.' },
        { status: 404, headers }
      )
    }
  const db = await createClient()
  if (!db)
    return {
      response: NextResponse.json(
        { error: 'Connection unavailable.' },
        { status: 503, headers }
      )
    }
  const r = await workRpc(db)('gros_work_status', { t: ctx.tenantId, work: id })
  const parsed = workRecordSchema.safeParse(r.data)
  if (r.error || !parsed.success)
    return {
      response: NextResponse.json(
        { error: 'Work unavailable.' },
        { status: r.error?.code === '42501' ? 404 : 503, headers }
      )
    }
  return { data: parsed.data }
}
export async function GET(_request: NextRequest, params: Params) {
  const r = await read(params)
  return r.response ?? NextResponse.json(r.data, { headers })
}
export async function POST(request: NextRequest, params: Params) {
  if (!sameGrosOrigin(request))
    return NextResponse.json(
      { error: 'Origin refused.' },
      { status: 403, headers }
    )
  const r = await read(params)
  if (r.response) return r.response
  if (r.data?.canResume) {
    const id = r.data.id
    after(async () => {
      const service = createServiceClient()
      if (service) await runGrosWork(service, id)
    })
  }
  return NextResponse.json(r.data, { headers })
}
