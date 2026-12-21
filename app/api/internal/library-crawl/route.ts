import { after, NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { continueLibraryCrawl } from '@/features/email/block-library/crawl-continuation'
import { runLibraryCrawl } from '@/features/email/block-library/crawl-worker'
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
  const emailLibrary =
    new URL(request.url).searchParams.get('feature') === 'email-library'
  after(async () => {
    if (emailLibrary) {
      const { drainCatalog } =
        await import('@/features/admin-email-catalog/http')
      await drainCatalog(db).catch(() => undefined)
      return
    }
    const result = await runLibraryCrawl(db)
    if (result.processed > 0 && !result.error) await continueLibraryCrawl(db)
  })
  return NextResponse.json(
    { accepted: true },
    { status: 200, headers: { 'cache-control': 'no-store' } }
  )
}
