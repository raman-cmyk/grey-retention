import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { builtFlows, journeyBuildOn } from '@/features/journey/built'
import { chosenPack } from '@/features/journey/pack-store'
import { SampleNote, Tabs } from '@/features/journey/parts'
import { journeyView } from '@/features/journey/read'
import { isTemplateGroup } from '@/features/journey/templates'
import {
  templateNext,
  TemplatesScreen
} from '@/features/journey/templates-screen'
import { createClient } from '@/lib/supabase/server'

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
  const [view, db] = await Promise.all([journeyView(context), createClient()])
  const [flows, choice] = db
    ? await Promise.all([
        builtFlows(db, context.tenantId),
        chosenPack(db, context.tenantId)
      ])
    : [[], null]
  const request =
    journeyBuildOn() && context.tenantRole === 'owner'
      ? crypto.randomUUID()
      : null
  return (
    <AppPage current="flows" title="Flow templates">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs current="templates" />
        <SampleNote sample={view.state === 'ready' && view.sample} />
      </div>
      <TemplatesScreen
        group={isTemplateGroup(kind) ? kind : null}
        pack={choice?.pack ?? null}
        next={(template) => templateNext(template, { view, flows, request })}
      />
    </AppPage>
  )
}
