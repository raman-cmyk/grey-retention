import type { Metadata } from 'next'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readNeeds } from '@/features/needs/read'
import { NeedsScreen } from '@/features/needs/screen'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const metadata: Metadata = { title: 'What GROS needs' }
// Always this person's own workspace, never made at build time.
export const dynamic = 'force-dynamic'
// Check now looks at every need again.
export const maxDuration = 60

/** What GROS needs (ONB-203), under Brand. */
export default async function NeedsPage() {
  const context = await requireRequestContext('client')
  const needs = await read(context.tenantId)
  return <NeedsScreen needs={needs} role={context.tenantRole ?? 'staff'} />
}

async function read(tenantId: string) {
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
