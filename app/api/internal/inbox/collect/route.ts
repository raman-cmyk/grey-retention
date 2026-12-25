import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { collectInbox } from '@/features/inbox/collect-run'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 60
const headers = { 'cache-control': 'no-store' }

export async function GET(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers }
    )
  const db = createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503, headers }
    )
  try {
    const run = await collectInbox(db)
    return NextResponse.json(run, {
      status: run.state === 'failed' ? 500 : 200,
      headers
    })
  } catch {
    return NextResponse.json(
      { state: 'failed', code: 'inbox_collect_failed' },
      { status: 500, headers }
    )
  }
}
