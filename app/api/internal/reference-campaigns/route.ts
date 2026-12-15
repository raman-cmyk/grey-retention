import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runBuildDelivery } from '@/features/campaign-workspace/delivery-worker'
import { runCampaignAutomation } from '@/features/campaign-workspace/automation'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
export const runtime = 'nodejs'
export const maxDuration = 300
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
  const started = Date.now()
  await runReferenceCampaign(db, null)
  if (Date.now() - started < 20000) await runBuildDelivery(db, null)
  const automation =
    Date.now() - started < 30000
      ? await runCampaignAutomation(db)
      : { queued: 0, blocked: 0, deferred: true }
  return NextResponse.json(
    { checked: true, automation },
    { headers: { 'cache-control': 'no-store' } }
  )
}
