import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  Problem,
  SampleNote,
  Tabs,
  templateHref,
  Updating
} from '@/features/journey/parts'
import { templateOf } from '@/features/journey/templates'
import { templateState } from '@/features/journey/templates-read'
import {
  templateNext,
  TemplateScreen
} from '@/features/journey/templates-screen'

export const metadata: Metadata = { title: 'Flow template' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** FLOW-LIB-001: one flow template of GROS, to read and to use. */
export default async function FlowTemplatePage({
  params
}: {
  params: Promise<{ key: string }>
}) {
  const context = await requireRequestContext('client')
  const template = templateOf((await params).key)
  if (!template) notFound()
  const state = await templateState(context)
  const { view } = state
  return (
    <AppPage current="flows" title={template.name}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs current="templates" />
        <SampleNote sample={view.state === 'ready' && view.sample} />
        <Updating view={view} />
      </div>
      {view.state === 'reconnect' || view.state === 'unavailable' ? (
        <Problem problem={view} here={templateHref(template.key)} />
      ) : null}
      <TemplateScreen
        template={template}
        next={templateNext(template, state)}
      />
    </AppPage>
  )
}
