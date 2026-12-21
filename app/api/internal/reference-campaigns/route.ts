import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
import { runGeminiImageProbe } from '@/features/email-replica/v9/image-probe'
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
  await runReferenceCampaign(db, null)
  return NextResponse.json(
    { checked: true },
    { headers: { 'cache-control': 'no-store' } }
  )
}

export async function POST(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (request.nextUrl.searchParams.get('check') !== 'gemini-product-image')
    return NextResponse.json({ error: 'Unknown diagnostic' }, { status: 400 })
  const db = createServiceClient()
  if (!db)
    return NextResponse.json({ error: 'Server unavailable' }, { status: 503 })
  const headers = { 'cache-control': 'no-store' }
  try {
    return NextResponse.json(await runGeminiImageProbe(db), { headers })
  } catch (error) {
    const message =
      error instanceof Error && error.message.startsWith('Nano Banana')
        ? error.message
        : 'Gemini product image diagnostic failed.'
    return NextResponse.json({ error: message }, { status: 502, headers })
  }
}
