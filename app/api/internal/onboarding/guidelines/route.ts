import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { runGuidelinesReadings } from '@/features/onboarding/guidelines/run'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 120
const noStore = { 'cache-control': 'no-store' }

/**
 * BDI-004b: the guidelines readers' run. The scheduled GitHub Actions job
 * (the onboarding readers' workflow) calls this with `Authorization:
 * Bearer <CRON_SECRET>`. GET `?peek=1` only says how many guidelines reads
 * are waiting; GET reads them (each PDF's model call capped at 30
 * seconds) and answers with counts only.
 */
export async function GET(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: noStore }
    )
  const db = createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503, headers: noStore }
    )
  if (request.nextUrl.searchParams.get('peek') === '1') {
    const waiting = await (
      db as unknown as {
        rpc(fn: 'guidelines_readings_waiting'): PromiseLike<{
          data: number | null
          error: unknown
        }>
      }
    ).rpc('guidelines_readings_waiting')
    if (waiting.error)
      return NextResponse.json(
        { error: 'Waiting reads unavailable' },
        { status: 500, headers: noStore }
      )
    return NextResponse.json(
      { waiting: waiting.data ?? 0 },
      { headers: noStore }
    )
  }
  const run = await runGuidelinesReadings(db)
  return NextResponse.json(run, {
    status: run.state === 'done' ? 200 : 500,
    headers: noStore
  })
}
