import '@/app/styles/campaigns.css'
import type { Metadata } from 'next'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readCustomerInsightsSoon } from '@/features/audiences/insights-live'
import { audiencesReadModel } from '@/features/audiences/read-model'
import { AudiencesScreen, audienceTab } from '@/features/audiences/screen'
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
  searchParams: Promise<{ tab?: string | string[]; view?: string | string[] }>
}) {
  const context = await requireRequestContext('client')
  const params = await searchParams
  const tab = audienceTab(params.tab)
  const openCleanup = tab === 'segments' && params.view === 'cleanup'
  // The page shows the newest stored read; a newer one (at most every 12
  // hours, GET only, this workspace only) is read after the page is sent.
  const view = await audiencesReadModel(context)
  if (
    view.state === 'reading' ||
    (view.state === 'ready' && !view.sample) ||
    (view.state === 'unavailable' && view.retry)
  )
    readCustomerInsightsSoon(createServiceClient(), context.tenantId)
  return (
    <AudiencesScreen
      view={view}
      owner={context.tenantRole === 'owner'}
      tab={tab}
      openCleanup={openCleanup}
    />
  )
}
