import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { flowTestRows } from '@/features/ab-tests/store'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  builtFlow,
  builtStore,
  journeySaveOn,
  journeyTurnOnOn,
  missingOffers,
  reportedProblems
} from '@/features/journey/built'
import {
  BuiltFlowScreen,
  flowWithResults,
  nextEmail
} from '@/features/journey/built-screen'
import { readFlowChanges } from '@/features/journey/changes'
import { rangeOf } from '@/features/journey/live'
import { builtHref } from '@/features/journey/message-link'
import { flowResults, klaviyoFlow } from '@/features/journey/read'
import { savedFlowNow } from '@/features/journey/sending'
import { startLists } from '@/features/journey/start-lists'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const metadata: Metadata = { title: 'Flow' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
/** Saving a flow in Klaviyo moves its pictures there first (FLOW-103). */
export const maxDuration = 60

/**
 * FLOW-102: a flow GROS is building; FLOW-103: saved in Klaviyo as a
 * draft; FLOW-104: turned on and off there by the owner.
 */
export default async function BuiltFlowPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const [{ id }, { email, version, days }, db] = await Promise.all([
    params,
    searchParams,
    createClient()
  ])
  if (!db) notFound()
  const [flow, store, changes] = await Promise.all([
    builtFlow(db, context.tenantId, id),
    builtStore(db, context.tenantId),
    z.uuid().safeParse(id).success
      ? readFlowChanges(db, context.tenantId, { flow: id })
      : null
  ])
  if (!flow) notFound()
  const range = rangeOf(days)
  // The address names the open email, so the page stays on it when a change
  // is asked for, made or taken back.
  const first = nextEmail(flow) ?? flow.emails[0]
  if (email === undefined && first)
    redirect(builtHref(flow.id, first.position, undefined, range))
  // A saved flow shows what Klaviyo says about it now (FLOW-104): one short
  // read. Null when Klaviyo cannot say; the page then says so.
  const owner = context.tenantRole === 'owner'
  const service = createServiceClient()
  const [klaviyo, lists, reported, offerless, tests] = await Promise.all([
    savedFlowNow(db, context.tenantId, flow),
    owner && journeySaveOn() ? startLists(db, context.tenantId, flow) : null,
    reportedProblems(service, context.tenantId, flow),
    missingOffers(service, context.tenantId, flow),
    // ABT-001: never stops the page.
    flowTestRows(db, context.tenantId, { flow: flow.id }).catch(() => [])
  ])
  const saved = flowWithResults(flow, klaviyo)
  return (
    <PageFrame
      className="gros-flows"
      bar={<TopBar current="flows" title="Flow" />}
    >
      <BuiltFlowScreen
        flow={flow}
        asked={email}
        version={version}
        owner={owner}
        store={store}
        canSave={journeySaveOn()}
        lists={lists}
        canTurnOn={journeyTurnOnOn()}
        klaviyo={klaviyo}
        changes={changes}
        reported={reported}
        offerless={offerless}
        test={tests[0]?.id ?? null}
        results={
          saved
            ? {
                range,
                read: flowResults(context, saved, range),
                flow: klaviyoFlow(context, saved)
              }
            : null
        }
        request={crypto.randomUUID()}
      />
    </PageFrame>
  )
}
