import { NextResponse, type NextRequest } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { runShopifyChecks } from '@/features/shopify/check'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
export const runtime = 'nodejs'
export const maxDuration = 60
const noStore = { 'cache-control': 'no-store' }

/**
 * SHOPIFY-ACCESS hourly run: the scheduled GitHub Actions job calls this
 * with `Authorization: Bearer <CRON_SECRET>`. Every connected store is
 * asked how many of its saved products are left, their prices, and whether
 * the owner's codes work. Reads Shopify only, only with the owner's
 * `SHOPIFY_MODE=live`, and answers with counts only.
 */
export async function GET(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: noStore }
    )
  const db = createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503, headers: noStore }
    )
  try {
    const run = await runShopifyChecks(db)
    return NextResponse.json(run, { headers: noStore })
  } catch (error) {
    logger.error('Shopify check run failed', {
      code: (error as { code?: string }).code ?? 'shopify_run_error'
    })
    return NextResponse.json(
      { state: 'failed', code: 'shopify_run_error' },
      { status: 500, headers: noStore }
    )
  }
}
