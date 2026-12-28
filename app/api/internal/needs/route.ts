import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { runDailyNeeds } from '@/features/needs/check'
import { revivePhotoChecks } from '@/features/popups/photo-reader'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 60
const noStore = { 'cache-control': 'no-store' }
/** Every started check has ended by then, well inside the 60 s. */
const budgetMs = 50_000

/**
 * ONB-201 hourly run: the scheduled GitHub Actions job calls this with
 * `Authorization: Bearer <CRON_SECRET>`. Photos whose failure has since been
 * fixed get their tries back, then each active workspace's needs are checked
 * once a day. Reads saved records only and answers with counts only.
 */
export async function GET(request: NextRequest) {
  const deadline = Date.now() + budgetMs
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
  // The photos never hold up the check; null says they were not looked at.
  const revived = await revivePhotoChecks(db).catch((error: unknown) => {
    logger.error('Photo checks not revived', {
      code: String((error as { code?: unknown } | null)?.code ?? 'revive_error')
    })
    return null
  })
  try {
    const run = await runDailyNeeds(db, { deadline })
    return NextResponse.json({ revived, ...run }, { headers: noStore })
  } catch (error) {
    logger.error('Daily needs run failed', {
      code: String((error as { code?: unknown } | null)?.code ?? 'needs_error')
    })
    return NextResponse.json(
      { state: 'failed', code: 'needs_run_error' },
      { status: 500, headers: noStore }
    )
  }
}
