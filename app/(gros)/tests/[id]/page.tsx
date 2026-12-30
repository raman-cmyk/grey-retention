import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { versionB } from '@/features/ab-tests/change'
import { readFlowTests } from '@/features/ab-tests/flow-tests'
import { FlowTestScreen } from '@/features/ab-tests/test-screen'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  builtFlow,
  builtStore,
  journeyTurnOnOn
} from '@/features/journey/built'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'A/B test' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
/** Choosing a version changes one step in Klaviyo. */
export const maxDuration = 60

/** ABT-001: one test inside a flow GROS built. */
export default async function TestPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const [{ id }, { email }, db] = await Promise.all([
    params,
    searchParams,
    createClient()
  ])
  if (!db || !z.uuid().safeParse(id).success) notFound()
  const [test] = await readFlowTests(context, db, { id })
  if (!test) notFound()
  const [flow, store] = await Promise.all([
    test.flow ? builtFlow(db, context.tenantId, test.flow.id) : null,
    builtStore(db, context.tenantId)
  ])
  return (
    <PageFrame bar={<TopBar current="tests" title="A/B test" />}>
      <FlowTestScreen
        test={test}
        flow={flow}
        other={flow && versionB(flow.emails, test.row.change)}
        asked={email}
        store={store}
        owner={context.tenantRole === 'owner'}
        canChange={journeyTurnOnOn()}
      />
    </PageFrame>
  )
}
