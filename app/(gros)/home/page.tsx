import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readCustomerInsightsSoon } from '@/features/audiences/insights-live'
import { keepFlowsReady } from '@/features/journey/read'
import { audiencesReadModel } from '@/features/audiences/read-model'
import { KlaviyoSavings } from '@/features/home/klaviyo-savings'
import { createServiceClient } from '@/lib/supabase/service'
import { validMessageCursor } from '@/features/gros/params'
import { askReadModel } from '@/features/gros/read-model'
import { readAutopilot } from '@/features/autopilot/service'
import { AskContent } from '@/features/gros/screen'
import { homeDashboardRead } from '@/features/home/dashboard-read'
import { AutopilotOffer, HomeResults } from '@/features/home/screen'
import { Stopped } from '@/features/home/stopped'
import { readStopped } from '@/features/home/stopped-read'
import { mayFix } from '@/features/needs/registry'
import { needsPage } from '@/features/needs/page-read'
import { NeedsHomeCard } from '@/features/needs/screen'
import { createClient } from '@/lib/supabase/server'
import '@/app/styles/campaigns.css'
import '@/app/styles/campaigns-reference.css'
import '@/app/styles/campaign-modals.css'
export const metadata: Metadata = { title: 'Home' }
export const maxDuration = 120
type Params = { chat?: string | string[]; before?: string | string[] }
/**
 * ASK-CHAT-001: the chat comes first and fills the screen; what GROS needs and
 * the results stand below it. Independent streams keep analytics from holding
 * up the conversation.
 */
export default function HomePage({
  searchParams
}: {
  searchParams: Promise<Params>
}) {
  return (
    <AppPage current="home" title="Home">
      <Suspense fallback={null}>
        <WhatStopped />
      </Suspense>
      <Suspense
        fallback={
          <div
            className="h-[clamp(520px,calc(100dvh-170px),860px)] rounded-[20px] bg-white p-8"
            aria-busy="true"
          >
            <p role="status">Opening Ask GROS</p>
          </div>
        }
      >
        <HomeChat searchParams={searchParams} />
      </Suspense>
      <div className="grid items-start gap-[var(--space-5)] lg:grid-cols-2 [&>:only-child]:col-span-full">
        <Suspense fallback={null}>
          <NeedsBlock />
        </Suspense>
        <div className="flex flex-col gap-[var(--space-5)]">
          <Suspense fallback={null}>
            <Results />
          </Suspense>
          <Suspense fallback={null}>
            <Savings />
          </Suspense>
        </div>
      </div>
    </AppPage>
  )
}
/** ONB-203: first on Home, only while something that worked has stopped. */
async function WhatStopped() {
  const context = await requireRequestContext('client')
  const db = await createClient()
  const view = db
    ? await readStopped(db, createServiceClient(), context.tenantId)
    : null
  return view ? (
    <Stopped view={view} canFix={mayFix(view, context.tenantRole ?? 'staff')} />
  ) : null
}
/** UI-BRAND-7, the owner: "what GROS needs to be in home too". */
async function NeedsBlock() {
  const context = await requireRequestContext('client')
  const role = context.tenantRole
  return (
    <NeedsHomeCard
      needs={await needsPage(context.tenantId).catch(() => null)}
      role={role === 'owner' || role === 'admin' ? role : 'staff'}
    />
  )
}

async function HomeChat({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([
    requireRequestContext('client'),
    searchParams
  ])
  const db = await createClient()
  const [view, autopilot] = await Promise.all([
    askReadModel(context, {
      chat: params.chat,
      before: validMessageCursor(params.before)
    }),
    // The chat opens as before when this cannot be read.
    db ? readAutopilot(db, context).catch(() => null) : null
  ])
  return (
    <>
      <AskContent view={view} home autopilot={autopilot} />
      {!autopilot && context.tenantRole === 'owner' ? <AutopilotOffer /> : null}
    </>
  )
}
async function Results() {
  const context = await requireRequestContext('client')
  // FLOW-SPEED-001: the Flows pages then open at once, also the first time.
  const [view] = await Promise.all([
    homeDashboardRead(context),
    keepFlowsReady(context)
  ])
  return <HomeResults view={view} />
}

async function Savings() {
  const context = await requireRequestContext('client')
  const view = await audiencesReadModel(context)
  if (
    view.state === 'reading' ||
    (view.state === 'ready' && !view.sample) ||
    (view.state === 'unavailable' && view.retry)
  )
    readCustomerInsightsSoon(createServiceClient(), context.tenantId)
  return <KlaviyoSavings view={view} owner={context.tenantRole === 'owner'} />
}
