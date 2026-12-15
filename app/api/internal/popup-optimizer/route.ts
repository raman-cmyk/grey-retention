import { NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runPopupOptimizer } from '@/features/popups/optimizer'
import { challengerWriter } from '@/features/popups/optimizer-ai'

export const runtime = 'nodejs'
export const maxDuration = 60
/** Every started step ends by then, well inside `maxDuration`. */
const budgetMs = 40_000

/**
 * POP-AUTO-103: the self-optimizing popups, called by the scheduled jobs
 * workflow (`Authorization: Bearer <CRON_SECRET>`). Decides running tests
 * and starts the next ones; safe to call twice at once.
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
  const popups = await runPopupOptimizer(client, {
    deadline: Date.now() + budgetMs,
    write: challengerWriter(client)
  })
  return NextResponse.json(
    { popups },
    { headers: { 'cache-control': 'no-store' } }
  )
}
