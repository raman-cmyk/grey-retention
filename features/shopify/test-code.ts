import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import { readCodes, type CodeNow } from '@/lib/providers/shopify/reads'
import { openStore, storeFailed } from './connection'

const callMs = 6_000

/**
 * CAMP-MONTH-001: what the brand's store says right now about a code that
 * may not be in its list here. Reads only and saves nothing. `none` without a
 * store to ask, `failed` when it did not answer.
 */
export async function testCode(
  db: SupabaseClient<Database>,
  tenantId: string,
  code: string,
  open: typeof openStore = openStore
): Promise<CodeNow | 'none' | 'failed'> {
  let store: Awaited<ReturnType<typeof openStore>> = null
  try {
    store = await open(db, tenantId, {
      waitUntil: Date.now() + callMs,
      timeoutMs: callMs
    })
    if (!store) return 'none'
    return (await readCodes(store.store, [code])).get(code) ?? 'failed'
  } catch (error) {
    if (error instanceof ShopifyError && store)
      await storeFailed(db, tenantId, store.revision, error, 'Shopify code')
    else logger.warn('Shopify code not tested')
    return 'failed'
  }
}
