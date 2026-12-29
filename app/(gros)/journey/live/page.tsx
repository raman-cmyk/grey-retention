import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { builtFlows } from '@/features/journey/built'
import { rangeOf } from '@/features/journey/live'
import { LiveScreen } from '@/features/journey/live-screen'
import {
  liveHref,
  Problem,
  SampleNote,
  Tabs,
  Updating
} from '@/features/journey/parts'
import { liveView } from '@/features/journey/read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Live flows' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** FLOW-106: the store's live flows and what they did. */
export default async function LiveFlowsPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const range = rangeOf((await searchParams).days)
  const [view, db] = await Promise.all([
    liveView(context, range),
    createClient()
  ])
  // FLOW-FIND-001: a flow GROS is still building is a draft too.
  const built = db ? await builtFlows(db, context.tenantId) : []
  return (
    <AppPage current="flows" title="Live flows">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs current="live" />
        <SampleNote sample={view.state === 'ready' && view.sample} />
        <Updating view={view} />
      </div>
      {view.state === 'ready' ? (
        <LiveScreen
          live={view.live}
          range={range}
          currency={view.currency}
          notes={view.notes}
          retry={view.retry}
          built={built}
        />
      ) : (
        <Problem problem={view} here={liveHref} />
      )}
    </AppPage>
  )
}
