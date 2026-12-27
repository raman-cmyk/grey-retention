import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { runEmailAngles } from '@/features/angles/live'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 60
const noStore = { 'cache-control': 'no-store' }

/**
 * ANGLE-001 hourly run: the scheduled GitHub Actions job calls this with
 * `Authorization: Bearer <CRON_SECRET>`. Sent emails without a tag yet get
 * their angle, offer and holiday. Reads Klaviyo only, only with the owner's
 * `KLAVIYO_MODE=live` and a real AI, and answers with counts only.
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
    const run = await runEmailAngles(db)
    return NextResponse.json(run, { headers: noStore })
  } catch (error) {
    logger.error('Email angles run failed', {
      code: (error as { code?: string }).code ?? 'angles_run_error'
    })
    return NextResponse.json(
      { state: 'failed', code: 'angles_run_error' },
      { status: 500, headers: noStore }
    )
  }
}
