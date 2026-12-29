import type { Metadata, Route } from 'next'
import { notFound } from 'next/navigation'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { FlowScreen } from '@/features/journey/flow-screen'
import { Problem, SampleNote } from '@/features/journey/parts'
import { flowView } from '@/features/journey/read'
import { parseChoices } from '@/features/journey/sequence'

export const metadata: Metadata = { title: 'Flow' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** FLOW-101: one of the store's Klaviyo flows, split by split. Read only. */
export default async function JourneyFlowPage({
  params,
  searchParams
}: {
  params: Promise<{ flowId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const [{ flowId }, { path, message }] = await Promise.all([
    params,
    searchParams
  ])
  const view = await flowView(context, flowId)
  if (view.state === 'not_found') notFound()
  return (
    <PageFrame
      className="gros-flows"
      bar={<TopBar current="flows" title="Flow" />}
    >
      {view.state === 'ready' ? (
        <>
          <SampleNote sample={view.sample} />
          <FlowScreen
            flow={view.flow}
            metrics={view.metrics}
            client={view.client}
            choices={parseChoices(path)}
            asked={message}
            edit={
              context.tenantRole === 'owner'
                ? (`/journey/${flowId}/edit` as Route)
                : null
            }
          />
        </>
      ) : (
        <>
          <h1 className="sr-only">Flow</h1>
          <Problem problem={view} here={`/journey/${flowId}` as Route} />
        </>
      )}
    </PageFrame>
  )
}
