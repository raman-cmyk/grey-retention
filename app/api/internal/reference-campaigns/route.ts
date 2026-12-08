import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
export const runtime = 'nodejs'
export const maxDuration = 120
export async function GET(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = createServiceClient()
  if (!db)
    return NextResponse.json({ error: 'Server unavailable' }, { status: 503 })
  // The claim selects the oldest due job whose workspace and owner remain
  // active. An abandoned/inaccessible job cannot starve another workspace.
  await runReferenceCampaign(db, null)
  return NextResponse.json(
    { checked: true },
    { headers: { 'cache-control': 'no-store' } }
  )
}
