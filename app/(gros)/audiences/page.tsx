import type { Metadata } from 'next'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { hygieneReadModel } from '@/features/audiences/hygiene-view'
import { readCustomerInsightsSoon } from '@/features/audiences/insights-live'
import { audiencesReadModel } from '@/features/audiences/read-model'
import { AudiencesScreen, audienceTab } from '@/features/audiences/screen'
import { getServerEnvironment } from '@/lib/env/server'
import { createServiceClient } from '@/lib/supabase/service'

export const metadata: Metadata = { title: 'Audiences' }
// The Klaviyo read after the page is sent (`after`) may take up to a minute.
export const maxDuration = 60

/**
 * Audiences (AUD-INSIGHTS-001): what the store's own Klaviyo data says
 * about its customers, with segment ideas to try and to leave out.
 */
export default async function AudiencesPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string | string[] }>
}) {
  const context = await requireRequestContext('client')
  const tab = audienceTab((await searchParams).tab)
  // The page shows the newest stored read; a newer one (at most every 12
  // hours, GET only, this workspace only) is read after the page is sent.
  if (getServerEnvironment().ADAPTER_MODE === 'real')
    readCustomerInsightsSoon(createServiceClient(), context.tenantId)
  // PICK-101: the "Left out" card is on the Segments tab only.
  const [view, hygiene] = await Promise.all([
    audiencesReadModel(context),
    tab === 'segments' ? hygieneReadModel(context) : undefined
  ])
  return (
    <AudiencesScreen
      view={view}
      owner={context.tenantRole === 'owner'}
      tab={tab}
      hygiene={hygiene}
    />
  )
}
