import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { startAdsReading } from '@/features/brand/onboarding/ads/start'
import { startCatalogReading } from '@/features/brand/onboarding/catalog/start'
import { startHistoryReading } from '@/features/brand/onboarding/history/start'
import { startReviewsReading } from '@/features/brand/onboarding/reviews/start'
import { startSiteReading } from '@/features/brand/onboarding/site/start'

type Db = SupabaseClient<Database>
type Start = (
  db: Db,
  tenantId: string
) => Promise<{ ok: true } | { ok: false; code: string }>

/** Every source the Brand page's Check now reads again. */
export const checkNowStarts: readonly Start[] = [
  startCatalogReading,
  startSiteReading,
  startHistoryReading,
  startReviewsReading,
  startAdsReading
]

/** A source that cannot be read yet is no failure (no website, no Klaviyo). */
const notYet = new Set(['no_website', 'connect_klaviyo'])

export type CheckNowAnswer = { error?: string; message?: string }

/**
 * BRAND-FRESH-001: the owner's Check now. Starts every source's read with
 * the owner's own commands (at most one a day each: a source already read
 * today is not read twice). The onboarding readers' run reads them within
 * about 15 minutes.
 */
export async function checkBrandNow(
  db: Db,
  tenantId: string,
  starts: readonly Start[] = checkNowStarts
): Promise<CheckNowAnswer> {
  const results = await Promise.all(
    starts.map((start) =>
      start(db, tenantId).catch(() => ({
        ok: false as const,
        code: 'unavailable'
      }))
    )
  )
  if (results.some((r) => !r.ok && r.code === 'access_denied'))
    return { error: 'Only the workspace owner can check the brand again.' }
  const started = results.filter((r) => r.ok).length
  const failed = results.filter((r) => !r.ok && !notYet.has(r.code)).length
  if (!started)
    return failed
      ? {
          error:
            'The check could not start. Nothing was changed. Try again in a minute.'
        }
      : { error: 'Add your website and connect Klaviyo first.' }
  return {
    message:
      'Checking your brand now. New information shows here in about 15 minutes. A source already checked today is not checked twice.'
  }
}
