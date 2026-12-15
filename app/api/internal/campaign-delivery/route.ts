import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runCampaignAutomation } from '@/features/campaign-workspace/automation'
import { runBuildDelivery } from '@/features/campaign-workspace/delivery-worker'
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
  const automation = await runCampaignAutomation(db)
  let checked = 0
  while (checked < 20 && Date.now() + 40000 < deadline) {
    if (!(await runBuildDelivery(db, null))) break
    checked++
  }
  return reply({ checked, automation })
}
