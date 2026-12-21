import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'

type Db = SupabaseClient<Database>

/**
 * BRAND-FRESH-001: how often each of the brand's sources is read again.
 * The database (`queue_brand_refresh`) enforces a full seven days between
 * automatic reads. The owner can request an earlier read on the Brand page.
 */
export const refreshEvery = {
  'brand.read_catalog': 'week',
  'brand.read_site': 'week',
  'brand.read_history': 'week',
  'brand.read_ads': 'week',
  'brand.read_reviews': 'week'
} as const

/** New reads queued per readers' run, at most. */
export const refreshLimit = 25

/** `queue_brand_refresh` (migration 20260914090140) until types are regenerated. */
type RefreshDatabase = Database & {
  public: {
    Functions: {
      queue_brand_refresh: { Args: { lim?: number }; Returns: number }
    }
  }
}

/**
 * Queues the brand reads that are due again, as the worker: products,
 * website, email history, ads and reviews every week, only
 * for sources read before. Returns how many reads were queued; a failure
 * is logged and counts as none, so the readers' run goes on.
 */
export async function queueBrandRefresh(
  db: Db,
  limit = refreshLimit
): Promise<number> {
  try {
    const { data, error } = await (
      db as unknown as SupabaseClient<RefreshDatabase>
    ).rpc('queue_brand_refresh', { lim: limit })
    if (error) throw error
    const queued = typeof data === 'number' ? data : 0
    if (queued) logger.info('Brand reads queued again', { queued })
    return queued
  } catch (error) {
    logger.warn('Brand refresh not queued', {
      code: (error as { code?: string })?.code ?? 'brand_refresh_error'
    })
    return 0
  }
}
