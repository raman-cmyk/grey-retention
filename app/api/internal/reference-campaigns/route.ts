import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { campaignTable } from '@/features/email-replica/campaign-store'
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
  const rows = await campaignTable(db)
    .select('id')
    .in('state', [
      'capturing',
      'generating',
      'repairing',
      'rendering',
      'pushing',
      'scheduling'
    ])
    .lte('available_at', new Date().toISOString())
    .or(`lease_until.is.null,lease_until.lt.${new Date().toISOString()}`)
    .order('updated_at')
    .limit(1)
  if (rows.error)
    return NextResponse.json(
      { error: 'Campaign queue unavailable' },
      { status: 503 }
    )
  for (const row of rows.data) await runReferenceCampaign(db, row.id)
  return NextResponse.json(
    { processed: rows.data.length },
    { headers: { 'cache-control': 'no-store' } }
  )
}
