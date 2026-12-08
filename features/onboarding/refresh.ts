import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'

type Db = SupabaseClient<Database>

/**
 * BRAND-FRESH-001: how often each of the brand's sources is read again.
 * The database (`queue_brand_refresh`) holds the same intervals, a little
 * shorter so a daily or weekly run never slips by one run.
 */
export const refreshEvery = {
  'brand.read_catalog': 'day',
  'brand.read_site': 'week',
  'brand.read_history': 'week',
  'brand.read_ads': 'week',
  'brand.read_reviews': 'week'
} as const

/** New reads queued per readers' run, at most. */
export const refreshLimit = 25

/** `queue_brand_refresh` (migration 20260914090137) until types are regenerated. */
type RefreshDatabase = Database & {
  public: {
    Functions: {
      queue_brand_refresh: { Args: { lim?: number }; Returns: number }
    }
  }
}

/**
 * Queues the brand reads that are due again, as the worker: the catalog
 * every day, the website, email history, ads and reviews every week, only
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
