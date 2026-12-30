import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runCampaignAutomation } from '@/features/campaign-workspace/automation'
import { runBuildDelivery } from '@/features/campaign-workspace/delivery-worker'
import { runCampaignMove } from '@/features/campaign-workspace/move-worker'
export const runtime = 'nodejs'
export const maxDuration = 180
/** Independent of slow model generation; every provider intent is persisted. */
export async function GET(request: NextRequest) {
  const reply = (data: unknown, status = 200) =>
    NextResponse.json(data, {
      status,
      headers: { 'cache-control': 'no-store' }
    })
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return reply({ error: 'Unauthorized' }, 401)
  const db = createServiceClient()
  if (!db) return reply({ error: 'Server unavailable' }, 503)
  const deadline = Date.now() + 145000
  // A move that stopped halfway first: its campaign may be a draft just now.
  let moved = 0
  while (moved < 10 && Date.now() + 100000 < deadline) {
    if (!(await runCampaignMove(db, null))) break
    moved++
  }
  const automation = await runCampaignAutomation(db)
  let checked = 0
  while (checked < 20 && Date.now() + 40000 < deadline) {
    if (!(await runBuildDelivery(db, null))) break
    checked++
  }
  return reply({ moved, checked, automation })
}
