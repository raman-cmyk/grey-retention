import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { JourneyScreen } from '@/features/journey/journey-screen'
import {
  journeyHref,
  Problem,
  SampleNote,
  Tabs
} from '@/features/journey/parts'
import { builtFlows, journeyBuildOn } from '@/features/journey/built'
import { journeyView } from '@/features/journey/read'
import { sitePopups } from '@/features/journey/site-popups-read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Flows' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** FLOW-101: the customer journey with the store's own Klaviyo flows on it. */
export default async function JourneyPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const { stage } = await searchParams
  const [view, db, popups] = await Promise.all([
    journeyView(context),
    createClient(),
    // FLOW-110: is a popup live on the website? Never fails the page.
    sitePopups(context).catch(() => null)
  ])
  // FLOW-102: the flows GROS is building, and Build for the owner.
  const flows = db ? await builtFlows(db, context.tenantId) : []
  const request =
    journeyBuildOn() && context.tenantRole === 'owner'
      ? crypto.randomUUID()
      : null
  return (
    <AppPage current="flows" title="Flows">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs current="journey" />
        <SampleNote sample={view.state === 'ready' && view.sample} />
      </div>
      {view.state === 'ready' ? (
        <JourneyScreen
          journey={view.journey}
          stage={stage}
          popups={popups}
          building={{ flows, request }}
        />
      ) : (
        <Problem problem={view} here={journeyHref} />
      )}
    </AppPage>
  )
}
