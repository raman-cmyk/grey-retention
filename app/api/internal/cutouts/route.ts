import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import {
  cutoutJobs,
  cutoutResult,
  cutoutsWaiting,
  finishCutout,
  queueMissingCutouts
} from '@/features/cutouts/jobs'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 60
const noStore = { 'cache-control': 'no-store' }

const refuse = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: noStore })

/**
 * The cut-out worker (IMG-CUT-001) calls this with `Authorization: Bearer
 * <CRON_SECRET>`: GET `?peek=1` queues a cut-out for every product photo
 * that has none yet and says how many are waiting, GET hands out one photo
 * to cut out (its address and a signed upload link), and POST records one
 * result. The worker runs outside the app (a scheduled GitHub Actions
 * job), because a server function cannot run an image model.
 */
export async function GET(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return refuse('Unauthorized', 401)
  const db = createServiceClient()
  if (!db) return refuse('Server configuration unavailable', 503)
  try {
    if (request.nextUrl.searchParams.get('peek') === '1') {
      // Queueing failing never hides the photos already waiting.
      const queued = await queueMissingCutouts(db).catch((error) => {
        logger.warn('Cut-outs not queued', {
          code: (error as { code?: string }).code ?? 'cutout_queue_error'
        })
        return 0
      })
      return NextResponse.json(
        { waiting: await cutoutsWaiting(db), queued },
        { headers: noStore }
      )
    }
    return NextResponse.json(
      { jobs: await cutoutJobs(db) },
      { headers: noStore }
    )
  } catch (error) {
    logger.error('Cut-out jobs could not be handed out', {
      code: (error as { code?: string }).code ?? 'cutout_jobs_error'
    })
    return refuse('Cut-out jobs unavailable; they stay queued.', 500)
  }
}

export async function POST(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return refuse('Unauthorized', 401)
  const db = createServiceClient()
  if (!db) return refuse('Server configuration unavailable', 503)
  if (Number(request.headers.get('content-length') ?? 0) > 2_000)
    return refuse('Invalid cut-out result', 400)
  const body = await request.text()
  if (body.length > 2_000) return refuse('Invalid cut-out result', 400)
  let parsed: ReturnType<typeof cutoutResult.safeParse>
  try {
    parsed = cutoutResult.safeParse(JSON.parse(body))
  } catch {
    return refuse('Invalid cut-out result', 400)
  }
  if (!parsed.success) return refuse('Invalid cut-out result', 400)
  const done = await finishCutout(db, parsed.data)
  if (!done.ok)
    return NextResponse.json(
      { error: 'Cut-out not recorded', code: done.code },
      { status: done.code === 'PT409' ? 409 : 500, headers: noStore }
    )
  return NextResponse.json({ ok: true, made: done.made }, { headers: noStore })
}
