import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  builtFlow,
  builtStore,
  journeySaveOn,
  journeyTurnOnOn
} from '@/features/journey/built'
import { BuiltFlowScreen } from '@/features/journey/built-screen'
import { savedFlowNow } from '@/features/journey/sending'
import { createClient } from '@/lib/supabase/server'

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
  const [{ id }, { email, version }, db] = await Promise.all([
    params,
    searchParams,
    createClient()
  ])
  if (!db) notFound()
  const [flow, store] = await Promise.all([
    builtFlow(db, context.tenantId, id),
    builtStore(db, context.tenantId)
  ])
  if (!flow) notFound()
  // A saved flow shows what Klaviyo says about it now (FLOW-104): one short
  // read. Null when Klaviyo cannot say; the page then says so.
  const klaviyo = await savedFlowNow(db, context.tenantId, flow)
  return (
    <PageFrame bar={<TopBar current="flows" title="Flow" />}>
      <BuiltFlowScreen
        flow={flow}
        asked={email}
        version={version}
        owner={context.tenantRole === 'owner'}
        store={store}
        canSave={journeySaveOn()}
        canTurnOn={journeyTurnOnOn()}
        klaviyo={klaviyo}
      />
    </PageFrame>
  )
}
