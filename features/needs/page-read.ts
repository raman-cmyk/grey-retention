import 'server-only'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { readNeeds } from './read'
import type { Need } from './registry'

/** The needs for a page of this workspace; null when they could not be read. */
export async function needsPage(tenantId: string): Promise<Need[] | null> {
  try {
    const db = await createClient()
    if (!db) return null
    return await readNeeds(db, tenantId, {
      service: createServiceClient() ?? undefined
    })
  } catch (error) {
    logger.warn('needs.page_unreadable', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return null
  }
}
