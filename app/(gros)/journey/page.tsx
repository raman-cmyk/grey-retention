import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { keepInsightsFresh } from '@/features/audiences/fresh'
import { audiencesReadModel } from '@/features/audiences/read-model'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { builtFlows, journeyBuildOn } from '@/features/journey/built'
import { madeCrossSell } from '@/features/journey/cross-sell-read'
import { templateNotes } from '@/features/journey/flow-types'
import { FlowsTop } from '@/features/journey/flows-browser'
import { FlowsScreen } from '@/features/journey/flows-screen'
import { rangeOf } from '@/features/journey/live'
import {
  journeyHref,
  Problem,
  SampleNote,
  Updating
} from '@/features/journey/parts'
import { liveView } from '@/features/journey/read'
import { sitePopups } from '@/features/journey/site-popups-read'
import { readTemplates } from '@/features/journey/template-library-read'
import { allNext } from '@/features/journey/template-next'
import { uncounted } from '@/features/journey/uncounted'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Flows' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
// The flows are read first; the customers may be counted after the page is
// sent (`after`), which takes up to 70 seconds more.
export const maxDuration = 120

/** FLOW-ONE-001: the customer journey and the store's flows, on one page. */
export default async function FlowsPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const range = rangeOf((await searchParams).days)
  const [view, db, popups, audiences] = await Promise.all([
    liveView(context, range),
    createClient(),
    // FLOW-110: is a popup live on the website? Never fails the page.
    sitePopups(context).catch(() => null),
    // FLOW-112: the newest count of the store's customers.
    audiencesReadModel(context)
  ])
  const ready = view.state === 'ready' ? view : null
  // Not beside a new read of the flows: Klaviyo would slow both down. The page
  // reads itself again when that one is done.
  if (ready && !ready.updating) keepInsightsFresh(audiences, context.tenantId)
  // FLOW-102: the flows GROS is building, and Build for the owner.
  const [built, crossSell] = db
    ? await Promise.all([
        builtFlows(db, context.tenantId),
        // CAMP-NEXT-001: sample flows say nothing about his own products.
        ready && !ready.sample
          ? madeCrossSell(db, context.tenantId, audiences).catch(() => null)
          : null
      ])
    : [[], null]
  const buildOn = journeyBuildOn()
  const templates = await readTemplates(db)
  const canBuild = buildOn && context.tenantRole === 'owner'
  return (
    <AppPage current="flows" title="Flows">
      <FlowsTop
        range={ready && range}
        needsSetup={!!ready?.journey.signals.some((s) => s.state === 'missing')}
        templates={templates}
        next={allNext(
          {
            view,
            flows: built,
            buildOn,
            request: canBuild ? crypto.randomUUID() : null
          },
          templates
        )}
        notes={
          ready ? templateNotes(ready.journey, built, crossSell, templates) : {}
        }
      >
        <SampleNote sample={!!ready?.sample} />
        <Updating
          view={
            ready && !ready.updating && popups?.updating
              ? { state: ready.state, updating: true, at: popups.at }
              : view
          }
        />
      </FlowsTop>
      {view.state === 'ready' ? (
        <FlowsScreen
          journey={view.journey}
          live={view.live}
          range={range}
          currency={view.currency}
          notes={view.notes}
          retry={view.retry}
          popups={popups}
          built={built}
          canBuild={canBuild}
          // Real numbers never stand beside sample flows, nor the reverse.
          people={
            audiences.state === 'ready' && audiences.sample === view.sample
              ? audiences.insights.people
              : null
          }
          counting={audiences.state === 'reading'}
          uncounted={uncounted(audiences, view.sample)}
          crossSell={crossSell}
          templates={templates}
        />
      ) : (
        <Problem problem={view} here={journeyHref} />
      )}
    </AppPage>
  )
}
