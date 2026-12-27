import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { builtFlow, builtStore } from '@/features/journey/built'
import { BuiltFlowScreen } from '@/features/journey/built-screen'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Flow' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'

/** FLOW-102: a flow GROS is building. It is in GROS only, not in Klaviyo. */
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
  return (
    <PageFrame bar={<TopBar current="flows" title="Flow" />}>
      <BuiltFlowScreen
        flow={flow}
        asked={email}
        version={version}
        owner={context.tenantRole === 'owner'}
        store={store}
      />
    </PageFrame>
  )
}
