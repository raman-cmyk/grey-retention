import { after, NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runLibraryCrawl } from '@/features/block-library/crawl-worker'
export const runtime = 'nodejs'
export const maxDuration = 240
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
    return NextResponse.json({ error: 'Worker unavailable' }, { status: 503 })
  after(async () => {
    await runLibraryCrawl(db)
  })
  return NextResponse.json(
    { accepted: true },
    { status: 202, headers: { 'cache-control': 'no-store' } }
  )
}
