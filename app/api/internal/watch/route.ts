import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { watchPipelines } from '@/features/operations/pipeline-watch'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 30
const noStore = { 'cache-control': 'no-store' }

/**
 * The pipeline watchdog (OPS-WATCH-001): the "Pipeline watch" GitHub
 * Actions workflow calls this with `Authorization: Bearer <CRON_SECRET>`
 * and turns its answer into one GitHub issue. Answers 200 with
 * `{ ok, checkedAt, problems }` whether or not something is wrong: counts,
 * codes and plain words only, never email content or names.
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
  try {
    return NextResponse.json(await watchPipelines(db), { headers: noStore })
  } catch {
    return NextResponse.json(
      { error: 'pipeline_watch_read_failed' },
      { status: 500, headers: noStore }
    )
  }
}
