import { after, NextResponse } from 'next/server'
import {
  consumeCatalogToken,
  ensureCatalogSchedule
} from '@/features/admin-email-catalog/schedule'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import { continueLibraryCrawl } from '@/features/block-library/crawl-continuation'
import { runLibraryCrawl } from '@/features/block-library/crawl-worker'
export const runtime = 'nodejs'
export const maxDuration = 240
export async function GET(request: Request) {
  const emailLibrary =
    new URL(request.url).searchParams.get('feature') === 'email-library'
  const authorization = request.headers.get('authorization')
  const cron = cronAuthorized(authorization, process.env.CRON_SECRET)
  const denied = () =>
    NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // The database timer's one-use token opens only the email library lane.
  if (!cron && !emailLibrary) return denied()
  const db = createServiceClient()
  if (!cron && !(db && (await consumeCatalogToken(db, authorization))))
    return denied()
  if (!db)
    return NextResponse.json({ error: 'Worker unavailable' }, { status: 503 })
  after(async () => {
    if (emailLibrary) {
      await ensureCatalogSchedule(db)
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
