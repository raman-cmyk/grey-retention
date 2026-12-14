import { NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runPhotoChecks } from '@/features/popups/photo-check-worker'

export const runtime = 'nodejs'
export const maxDuration = 120
/** Every started check ends by then, well inside `maxDuration`. */
const budgetMs = 100_000

/**
 * POP-FIX-105: the one-time brand photo checks, called by the scheduled jobs
 * workflow after the sweep (`Authorization: Bearer <CRON_SECRET>`). Four
 * checks side by side for up to 100 seconds, round-robin across workspaces;
 * safe to call twice at once (each photo is leased). Without a vision model
 * in production it checks nothing and says so.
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
  const photos = await runPhotoChecks(db, {
    deadline: Date.now() + budgetMs
  }).catch(() => ({ state: 'failed' as const, code: 'photo_check_error' }))
  return NextResponse.json(
    { photos },
    {
      status: 'state' in photos && photos.state === 'failed' ? 500 : 200,
      headers: { 'cache-control': 'no-store' }
    }
  )
}
