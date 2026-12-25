import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { collectInbox } from '@/features/inbox/collect-run'
import { createServiceClient } from '@/lib/supabase/service'
import {
  ensureInboxSchedule,
  consumeInboxScheduleToken
} from '@/features/inbox/collection-schedule'
export const runtime = 'nodejs'
export const maxDuration = 60
const headers = { 'cache-control': 'no-store' }

export async function GET(request: NextRequest) {
  let db: ReturnType<typeof createServiceClient> = null
  const authorization = request.headers.get('authorization')
  if (!cronAuthorized(authorization, process.env.CRON_SECRET)) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization ?? '')?.[1]
    if (token) db = createServiceClient()
    if (!token || !db || !(await consumeInboxScheduleToken(db, token)))
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers }
      )
  }
  db ??= createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503, headers }
    )
  try {
    await ensureInboxSchedule(db)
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
