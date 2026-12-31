import { NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { runAutopilot } from '@/features/autopilot/runner'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 300

/**
 * AUTOPILOT-001: the stores on Autopilot, called by the scheduled jobs
 * workflow (`Authorization: Bearer <CRON_SECRET>`). Safe to call twice at
 * once: each store is leased.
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
  const autopilot = await runAutopilot(db, { deadline: Date.now() + 280_000 })
  return NextResponse.json(
    { autopilot },
    { headers: { 'cache-control': 'no-store' } }
  )
}
