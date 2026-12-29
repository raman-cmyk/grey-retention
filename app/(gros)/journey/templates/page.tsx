import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  Problem,
  SampleNote,
  Tabs,
  templatesHref,
  Updating
} from '@/features/journey/parts'
import { isTemplateGroup } from '@/features/journey/templates'
import {
  templateNext,
  TemplatesScreen
} from '@/features/journey/templates-screen'
import { templateState } from '@/features/journey/templates-read'

export const metadata: Metadata = { title: 'Flow templates' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** FLOW-105: the flows an owner can browse and start. */
export default async function FlowTemplatesPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const { kind } = await searchParams
  const state = await templateState(context)
  const { view } = state
  return (
    <AppPage current="flows" title="Flow templates">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs current="templates" />
        <SampleNote sample={view.state === 'ready' && view.sample} />
        <Updating view={view} />
      </div>
      {view.state === 'reconnect' || view.state === 'unavailable' ? (
        <Problem problem={view} here={templatesHref} />
      ) : null}
      <TemplatesScreen
        group={isTemplateGroup(kind) ? kind : null}
        next={(template) => templateNext(template, state)}
      />
    </AppPage>
  )
}
