import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import { readCustomerInsightsSoon } from './insights-live'
import type { AudiencesView } from './read-model'

/**
 * Counts a live store's customers again after the page is sent, at most every
 * 12 hours, or every hour until the people are counted (the claim in the database decides). GET only, this store only.
 */
export function keepInsightsFresh(view: AudiencesView, tenantId: string) {
  if (
    view.state === 'reading' ||
    (view.state === 'ready' && !view.sample) ||
    (view.state === 'unavailable' && view.retry)
  )
    readCustomerInsightsSoon(createServiceClient(), tenantId)
}
