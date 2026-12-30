import { NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runPopupOptimizer } from '@/features/popups/optimizer'
import { challengerWriter } from '@/features/popups/optimizer-ai'
import { runOfferTestOrders } from '@/features/popups/offer-test/orders'
import { runPopupMonitor } from '@/features/popups/monitor'
import { runSignupRetry } from '@/features/popups/signup-retry'
import { checkWelcomeFlow } from '@/features/popups/welcome-server'

export const runtime = 'nodejs'
export const maxDuration = 60
/** Every started step ends by then, well inside `maxDuration`. */
const budgetMs = 40_000

/** Waiting sign-ups go first, then the monitor; the optimizer gets the rest. */
const retryMs = 8_000
const monitorMs = 20_000
/** Orders of offer tests come last, with what is left inside `maxDuration`. */
const ordersMs = 52_000

/**
 * POP-AUTO-103 and POP-AUTO-104: live popups, called by the scheduled jobs
 * workflow (`Authorization: Bearer <CRON_SECRET>`). First the sign-ups that
 * wait for Klaviyo (POP-UX-201), then the monitor (alerts and safe
 * actions), then the optimizer (decides running tests and
 * starts the next ones), then the orders of offer tests. Safe to call twice at once.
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
  const signups = await runSignupRetry(client, {
    deadline: started + retryMs
  })
  const monitor = await runPopupMonitor(client, {
    deadline: started + monitorMs,
    welcome: checkWelcomeFlow
  })
  const popups = await runPopupOptimizer(client, {
    deadline: started + budgetMs,
    write: challengerWriter(client)
  })
  const orders = await runOfferTestOrders(client, {
    deadline: started + ordersMs
  })
  return NextResponse.json(
    { popups, monitor, signups, orders },
    { headers: { 'cache-control': 'no-store' } }
  )
}
