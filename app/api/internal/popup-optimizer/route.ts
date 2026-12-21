import { NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runPopupOptimizer } from '@/features/popups/optimizer'
import { challengerWriter } from '@/features/popups/optimizer-ai'
import { runPopupMonitor } from '@/features/popups/monitor'
import { checkWelcomeFlow } from '@/features/popups/welcome-server'

export const runtime = 'nodejs'
export const maxDuration = 60
/** Every started step ends by then, well inside `maxDuration`. */
const budgetMs = 40_000

/** The monitor's share of the run; the optimizer gets the rest. */
const monitorMs = 15_000

/**
 * POP-AUTO-103 and POP-AUTO-104: live popups, called by the scheduled jobs
 * workflow (`Authorization: Bearer <CRON_SECRET>`). First the monitor
 * (alerts and safe actions), then the optimizer (decides running tests and
 * starts the next ones). Safe to call twice at once.
 */
export async function GET(request: Request) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503 }
    )
  const client = db as unknown as Parameters<typeof runPopupOptimizer>[0]
  const started = Date.now()
  const monitor = await runPopupMonitor(client, {
    deadline: started + monitorMs,
    welcome: checkWelcomeFlow
  })
  const popups = await runPopupOptimizer(client, {
    deadline: started + budgetMs,
    write: challengerWriter(client)
  })
  return NextResponse.json(
    { popups, monitor },
    { headers: { 'cache-control': 'no-store' } }
  )
}
