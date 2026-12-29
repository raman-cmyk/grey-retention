import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { AppPage } from '@/components/gros/nav'
import { keepInsightsFresh } from '@/features/audiences/fresh'
import {
  audiencesReadModel,
  type AudiencesView
} from '@/features/audiences/read-model'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { JourneyScreen } from '@/features/journey/journey-screen'
import {
  journeyHref,
  Problem,
  SampleNote,
  Tabs
} from '@/features/journey/parts'
import { madeCrossSell } from '@/features/journey/cross-sell-read'
import { builtFlows, journeyBuildOn } from '@/features/journey/built'
import { lastStageCookie } from '@/features/journey/people'
import { journeyView } from '@/features/journey/read'
import { sitePopups } from '@/features/journey/site-popups-read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Flows' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
// The flows are read first; the customers may be counted after the page is
// sent (`after`), which takes up to 85 seconds more.
export const maxDuration = 120

/** Why no group shows a number of people; null when one does. */
function uncounted(audiences: AudiencesView, sample: boolean) {
  if (audiences.state === 'unavailable')
    return `Your customers are not counted yet. ${audiences.reason}`
  if (audiences.state !== 'ready' || audiences.sample !== sample) return null
  const { insights, stale } = audiences
  if (Object.values(insights.people ?? {}).some((n) => n !== null)) return null
  if (stale) return `Your customers are not counted yet. ${stale}`
  return 'window' in insights && !insights.window.complete
    ? 'Your customers are not counted yet. GROS could not read all of your orders in time'
    : 'Your customers are not counted yet'
}

/** FLOW-101: the customer journey with the store's own Klaviyo flows on it. */
export default async function JourneyPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  // Coming back without a group opens the one the owner left from.
  const stage =
    (await searchParams).stage ?? (await cookies()).get(lastStageCookie)?.value
  const [view, db, popups, audiences] = await Promise.all([
    journeyView(context),
    createClient(),
    // FLOW-110: is a popup live on the website? Never fails the page.
    sitePopups(context).catch(() => null),
    // FLOW-112: the newest count of the store's customers.
    audiencesReadModel(context)
  ])
  if (view.state === 'ready') keepInsightsFresh(audiences, context.tenantId)
  // FLOW-102: the flows GROS is building, and Build for the owner.
  const [flows, crossSell] = db
    ? await Promise.all([
        builtFlows(db, context.tenantId),
        // CAMP-NEXT-001: sample flows say nothing about his own products.
        view.state === 'ready' && !view.sample
          ? madeCrossSell(db, context.tenantId, audiences).catch(() => null)
          : null
      ])
    : [[], null]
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
          building={{
            flows,
            request,
            why: journeyBuildOn()
              ? 'The workspace owner can build it'
              : 'Building is switched off'
          }}
          // Real numbers never stand beside sample flows, nor the reverse.
          people={
            audiences.state === 'ready' && audiences.sample === view.sample
              ? audiences.insights.people
              : null
          }
          counting={audiences.state === 'reading'}
          uncounted={uncounted(audiences, view.sample)}
          crossSell={crossSell}
        />
      ) : (
        <Problem problem={view} here={journeyHref} />
      )}
    </AppPage>
  )
}
