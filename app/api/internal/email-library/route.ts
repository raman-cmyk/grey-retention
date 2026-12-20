import { after, NextResponse } from 'next/server'
import { drainCatalog } from '@/features/admin-email-catalog/http'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 90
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
  after(() => drainCatalog(db).catch(() => undefined))
  return NextResponse.json(
    { accepted: true },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
