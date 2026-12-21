import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { runCampaignMirror } from '@/features/klaviyo-mirror/live'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 60
const noStore = { 'cache-control': 'no-store' }

/**
 * KLV-MIRROR hourly run: the scheduled GitHub Actions job calls this with
 * `Authorization: Bearer <CRON_SECRET>`. Every workspace connected live to
 * Klaviyo gets a light campaign pull each hour and a full pull with the
 * day's results once a day. Reads Klaviyo only, only with the owner's
 * `KLAVIYO_MODE=live`, and answers with counts only.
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
    const run = await runCampaignMirror(db)
    return NextResponse.json(run, { headers: noStore })
  } catch (error) {
    logger.error('Klaviyo campaign mirror run failed', {
      code: (error as { code?: string }).code ?? 'mirror_run_error'
    })
    return NextResponse.json(
      { state: 'failed', code: 'mirror_run_error' },
      { status: 500, headers: noStore }
    )
  }
}
